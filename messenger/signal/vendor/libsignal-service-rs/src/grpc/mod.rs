use std::time::Duration;

use base64::prelude::*;
use prost::Message;
use tonic::{
    codegen::GrpcMethod,
    metadata::{Ascii, MetadataValue},
    service::{interceptor::InterceptedService, Interceptor},
    transport::{Certificate, Channel, ClientTlsConfig, Endpoint},
    Code, Request, Status,
};

use crate::{
    configuration::{self, ServiceConfiguration},
    push_service::{HttpAuth, ServiceError},
};

pub use libsignal_net_grpc::proto;

pub type ChatChannel = InterceptedService<Channel, ChatInterceptor>;

/// Adds Basic auth on the authenticated channel and logs every call.
#[derive(Clone)]
pub struct ChatInterceptor {
    authorization: Option<MetadataValue<Ascii>>,
}

impl Interceptor for ChatInterceptor {
    fn call(
        &mut self,
        mut request: Request<()>,
    ) -> Result<Request<()>, Status> {
        if let Some(method) = request.extensions().get::<GrpcMethod>() {
            tracing::debug!(
                service = method.service(),
                method = method.method(),
                authenticated = self.authorization.is_some(),
                "gRPC call"
            );
        }
        if let Some(authorization) = &self.authorization {
            request
                .metadata_mut()
                .insert("authorization", authorization.clone());
        }
        Ok(request)
    }
}

impl ChatInterceptor {
    fn unauthenticated() -> Self {
        Self {
            authorization: None,
        }
    }

    fn authenticated(auth: &HttpAuth) -> Result<Self, ServiceError> {
        let token = BASE64_STANDARD
            .encode(format!("{}:{}", auth.username, auth.password));
        let value = format!("Basic {token}").parse().map_err(|_| {
            ServiceError::InvalidFrame {
                reason: "credentials are not valid header characters",
            }
        })?;
        Ok(Self {
            authorization: Some(value),
        })
    }
}

/// Lazily-connected HTTP/2 channels to the chat server's gRPC endpoint.
///
/// Authenticated and unauthenticated calls use separate connections, as libsignal does.
#[derive(Clone)]
pub struct GrpcChannels {
    authenticated: Option<ChatChannel>,
    unauthenticated: ChatChannel,
}

impl GrpcChannels {
    pub fn new(
        cfg: &ServiceConfiguration,
        credentials: Option<&HttpAuth>,
        user_agent: &str,
    ) -> Result<Self, ServiceError> {
        let endpoint = endpoint(cfg, user_agent)?;
        let unauthenticated = InterceptedService::new(
            connect_lazy(&endpoint),
            ChatInterceptor::unauthenticated(),
        );
        let authenticated = credentials
            .map(|auth| {
                Ok::<_, ServiceError>(InterceptedService::new(
                    connect_lazy(&endpoint),
                    ChatInterceptor::authenticated(auth)?,
                ))
            })
            .transpose()?;

        Ok(Self {
            authenticated,
            unauthenticated,
        })
    }

    pub fn authenticated(&self) -> Result<ChatChannel, ServiceError> {
        self.authenticated.clone().ok_or(ServiceError::Unauthorized)
    }

    pub fn unauthenticated(&self) -> ChatChannel {
        self.unauthenticated.clone()
    }
}

fn endpoint(
    cfg: &ServiceConfiguration,
    user_agent: &str,
) -> Result<Endpoint, ServiceError> {
    let url = configuration::Endpoint::Grpc.into_url(cfg)?;
    let host = url.host_str().ok_or(ServiceError::InvalidFrame {
        reason: "gRPC URL has no host",
    })?;
    let tls = ClientTlsConfig::new()
        .ca_certificates(
            cfg.certificate_authorities
                .iter()
                .map(Certificate::from_pem),
        )
        .domain_name(host);
    Ok(Endpoint::from_shared(url.to_string())?
        .tls_config(tls)?
        .user_agent(user_agent)?
        .connect_timeout(Duration::from_secs(10))
        .http2_keep_alive_interval(Duration::from_secs(30))
        .keep_alive_while_idle(true))
}

/// Erevos: the channel goes through the proxy set (crate::proxy, Tor) when there is one, else
/// direct; a proxy set that cannot be used fails every connection rather than going direct.
fn connect_lazy(endpoint: &Endpoint) -> Channel {
    match crate::proxy::proxy() {
        Some(url) => endpoint
            .connect_with_connector_lazy(socks::Connector::new(&url)),
        None => endpoint.connect_lazy(),
    }
}

/// Erevos: a SOCKS5 connector for the gRPC channel: the host goes to the proxy by name (as
/// socks5h does), with the proxy's user name and password; TLS is put on top by tonic.
mod socks {
    use std::{future::Future, pin::Pin, task::Poll};

    use hyper_util::rt::TokioIo;
    use tokio::net::TcpStream;
    use tokio_socks::tcp::Socks5Stream;
    use tonic::codegen::{http::Uri, Service};

    type Stream = TokioIo<Socks5Stream<TcpStream>>;
    type BoxError = Box<dyn std::error::Error + Send + Sync>;

    #[derive(Clone)]
    pub struct Connector {
        /// The proxy's host and port, and its user name and password; None when the proxy set
        /// is not one this can use: then every connection fails.
        proxy: Option<(String, u16, Option<(String, String)>)>,
    }

    impl Connector {
        pub fn new(url: &str) -> Self {
            let proxy = url::Url::parse(url).ok().and_then(|u| {
                if !matches!(u.scheme(), "socks5" | "socks5h") {
                    return None;
                }
                let host = u.host_str()?.to_string();
                let port = u.port()?;
                let auth = (!u.username().is_empty()).then(|| {
                    (
                        percent_decode(u.username()),
                        percent_decode(u.password().unwrap_or_default()),
                    )
                });
                Some((host, port, auth))
            });
            Self { proxy }
        }
    }

    fn percent_decode(s: &str) -> String {
        url::form_urlencoded::parse(format!("x={s}").as_bytes())
            .next()
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default()
    }

    impl Service<Uri> for Connector {
        type Response = Stream;
        type Error = BoxError;
        type Future =
            Pin<Box<dyn Future<Output = Result<Stream, BoxError>> + Send>>;

        fn poll_ready(
            &mut self,
            _: &mut std::task::Context<'_>,
        ) -> Poll<Result<(), BoxError>> {
            Poll::Ready(Ok(()))
        }

        fn call(&mut self, uri: Uri) -> Self::Future {
            let proxy = self.proxy.clone();
            Box::pin(async move {
                let (host, port, auth) =
                    proxy.ok_or("the proxy set cannot be used")?;
                let target_host =
                    uri.host().ok_or("no host to connect to")?.to_string();
                let target_port = uri.port_u16().unwrap_or(443);
                let target = (target_host.as_str(), target_port);
                let stream = match &auth {
                    Some((user, pass)) => {
                        Socks5Stream::connect_with_password(
                            (host.as_str(), port),
                            target,
                            user,
                            pass,
                        )
                        .await?
                    },
                    None => {
                        Socks5Stream::connect((host.as_str(), port), target)
                            .await?
                    },
                };
                Ok(TokioIo::new(stream))
            })
        }
    }
}

const RETRY_INFO_TYPE_URL: &str = "type.googleapis.com/google.rpc.RetryInfo";

impl From<Status> for ServiceError {
    fn from(status: Status) -> Self {
        tracing::debug!(code = ?status.code(), message = status.message(), "gRPC call failed");
        match status.code() {
            Code::Unauthenticated | Code::PermissionDenied => {
                ServiceError::Unauthorized
            },
            Code::NotFound => ServiceError::NotFoundError,
            Code::ResourceExhausted => ServiceError::RateLimitExceeded {
                retry_after: retry_after(&status),
            },
            _ => ServiceError::Grpc(Box::new(status)),
        }
    }
}

fn retry_after(status: &Status) -> Option<chrono::Duration> {
    let details = proto::google::rpc::Status::decode(status.details()).ok()?;
    let info = details
        .details
        .iter()
        .find(|any| any.type_url == RETRY_INFO_TYPE_URL)?;
    let delay = proto::google::rpc::RetryInfo::decode(info.value.as_slice())
        .ok()?
        .retry_delay?;
    Some(
        chrono::Duration::seconds(delay.seconds)
            + chrono::Duration::nanoseconds(delay.nanos.into()),
    )
}
