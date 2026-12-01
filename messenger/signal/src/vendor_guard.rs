// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

//! Every connection the vendored libsignal-service-rs and presage make to Signal goes through the
//! proxy set (Tor), or fails: none goes direct while one is set (vendor/README-erevos.md). These
//! checks read their sources and fail when a newer commit brings a way out that does not go through
//! `crate::proxy`: a tonic channel, a reqwest client, or another dialer, so it is seen before it ships.

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    fn sources(dir: &Path, out: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(dir).unwrap().flatten() {
            let p = e.path();
            if p.is_dir() {
                sources(&p, out);
            } else if p.extension().is_some_and(|x| x == "rs") {
                out.push(p);
            }
        }
    }

    /// Each vendored source file, as (path from vendor/, its code before any `#[cfg(test)]`).
    fn vendored() -> Vec<(String, String)> {
        let vendor = Path::new(env!("CARGO_MANIFEST_DIR")).join("vendor");
        let mut files = Vec::new();
        for crate_dir in ["libsignal-service-rs/src", "presage/src"] {
            sources(&vendor.join(crate_dir), &mut files);
        }
        files
            .into_iter()
            .map(|p| {
                let text = std::fs::read_to_string(&p).unwrap();
                let code = text.split("#[cfg(test)]").next().unwrap_or_default();
                // Comments say what code did once; only code counts.
                let text = code.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
                (p.strip_prefix(&vendor).unwrap().display().to_string(), text)
            })
            .collect()
    }

    fn places(needle: &str) -> Vec<String> {
        vendored().into_iter().filter(|(_, t)| t.contains(needle)).map(|(p, _)| p).collect()
    }

    #[test]
    fn grpc_channels_go_through_the_proxy() {
        // tonic's own connector dials direct: only our connect_lazy may call it, when no proxy is set.
        assert_eq!(places(".connect_lazy()"), vec!["libsignal-service-rs/src/grpc/mod.rs".to_string()]);
        let grpc = vendored().into_iter().find(|(p, _)| p.ends_with("grpc/mod.rs")).unwrap().1;
        assert_eq!(grpc.matches(".connect_lazy()").count(), 1);
        assert!(grpc.contains("Some(url) => endpoint\n            .connect_with_connector_lazy(socks::Connector::new(&url))"));
        assert!(grpc.matches("connect_lazy(&endpoint)").count() == 2);
        assert!(places(".connect().await").is_empty(), "a tonic channel connected outside connect_lazy");
        assert_eq!(places("Endpoint::from"), vec!["libsignal-service-rs/src/grpc/mod.rs".to_string()]);
    }

    #[test]
    fn http_clients_go_through_the_proxy() {
        let mut builders = places("ClientBuilder::new()");
        builders.extend(places("Client::builder()"));
        builders.extend(places("Client::new()"));
        builders.sort();
        assert_eq!(builders, vec!["libsignal-service-rs/src/push_service/mod.rs".to_string(), "presage/src/model/previews.rs".to_string()]);
        for (path, text) in vendored() {
            if path.ends_with("push_service/mod.rs") {
                assert!(text.contains("match crate::proxy::reqwest_proxy()"));
            }
            if path.ends_with("manager/registered.rs") {
                assert!(text.contains("match libsignal_service::proxy::reqwest_proxy()"));
            }
        }
        // Link previews' builder is used only where the proxy is chosen.
        assert_eq!(places("previews::client_builder()"), vec!["presage/src/manager/registered.rs".to_string()]);
    }

    #[test]
    fn no_other_dialer() {
        for needle in ["TcpStream::connect", "UdpSocket::bind", "connect_with_connector", "DirectOrProxyProvider::direct"] {
            let found = places(needle);
            let allowed: &[&str] = match needle {
                "connect_with_connector" => &["libsignal-service-rs/src/grpc/mod.rs"],
                _ => &[],
            };
            assert!(found.iter().all(|p| allowed.contains(&p.as_str())), "{needle} in {found:?}");
        }
    }
}
