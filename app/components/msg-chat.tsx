// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { useRouter } from 'expo-router';
import { useScreenBack, useScreenParams } from '../lib/pane-route';
import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Pressable, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatTorSwitch } from './account-tor';
import { ProtectionLabel } from './protection-label';
import { msgProtection } from '../lib/protection-plus';
import { ipGate } from './ip-warning';
import { ChatScreen } from './chat-look';
import { DayMark, InThread } from './chat-thread-lines';
import { threadOn } from './thread-row';
import { newDayAt } from '../lib/day-mark';
import { THREAD_PAGE } from '../lib/thread-plus';
import { latestOf, useFirstPaint } from '../lib/first-paint';
import { Arrive, useListRise } from './rise';
import { KeyboardAwareScrollView } from './keyboard';
import { QUIET_MS } from './network-file';
import { LinkedText } from './linked-text';
import { NetworkChatNotify, useNetworkChatShown } from './network-chat-notify';
import { MessageMenu, type MenuAction } from './message-menu';
import { Quote, Reactions } from './message-parts';
import { SessionCallButtons, SessionGroupButton } from './session-more';
import { MicButton, RecordingLine, useVoiceCapture } from './matrix-voice';
import { usePhotoQuality } from './network-carry';
import { XmppStickerSheet } from './xmpp-stickers';
import { NetworkTrouble } from './network-trouble';
import { Button, Input, OptionList, Row, Sheet, Text, TextButton } from './ui';
import { ComposerPanel, IconButton } from './composer';
import { beforePanel, usePanelBack } from './panel-close';
import { CloseIcon, MoreIcon, OptionsIcon, PlusIcon } from './icons';
import { PhoneSign, ShortcutTile, VideoSign } from './shortcut-tile';
import { ClearWhoLine } from './clear-plus';
import { ask, confirm } from '../lib/alert';
import { CAN_COPY, copyText } from '../lib/clipboard';
import { t } from '../lib/i18n';
import { askAroundVpn } from '../lib/call-around-vpn';
import { callsOffNote } from '../lib/modes';
import { RECONNECTING, SERVICE_NAMES, markOf, marksText, type MsgMessage, type MsgService } from '../lib/messenger';
import { msgHistory } from '../lib/chat-history-plus';
import { exportNetworkChat } from '../lib/network-export';
import { accountThroughTor } from '../lib/account-tor';
import { messengerMediaThroughTor, messengerNow, msgTorNow, msgDelete, msgNotifyOf, msgOpenChat, msgReact, msgReadChat, msgSetNotify, msgSend, msgSendFile, onMessengerChange, msgChatTor, msgSetChatTor, msgTryAgain, signalAroundVpn, signalCallStart, signalCallsNone, signalNewOf, signalNewSeen } from '../lib/messenger-store';
import { callPermissions } from '../lib/call-permissions';
import { SignalVideoView } from '../modules/erevos-messenger';
import { mimeOfName } from '../lib/matrix-media';
import { CAN_OPEN_FILE, openFileWith } from '../lib/open-with';
import { saveBytes } from '../lib/save-file';
import { MEDIA_ALWAYS_THROUGH_ENGINE, msgFileBytes, msgShown, msgThroughEngine, msgWriteOut } from '../lib/msg-files';
import { pickFile, TooLargeError } from '../lib/pick-file';
import type { StickerToSend } from '../lib/sticker-send';
import { voiceNamed } from '../lib/group-media';
import { CAN_TAKE_PHOTOS, pickPhoto } from '../lib/pick-photo';
import { currentSpace } from '../lock/keys';
import { openOwnSticker, type OwnSticker, type StickerPlace } from '../lock/sticker-data';
import { space, withAlpha } from '../theme/colors';
import { msgWhere } from '../lib/clear-plus';
import { PERSON_EDGE, personInk } from '../lib/person-colour';
import { devicesWhen } from '../lib/protection';
import { isKeyNote } from '../lib/signal-device';
import { softBubble } from '../theme/bubbles';
import { BubbleInks, useTheme } from '../theme/context';

// A Messenger, Signal or Session chat (app/messenger-chat.tsx, app/signal-chat.tsx,
// app/session-chat.tsx), in the space's look: its messages as the engine gives them
// (lib/messenger-store.ts), with their photos, files, answers and reactions; a message held
// down can be answered, reacted to, copied, or deleted here or for everyone; text and files go.

/** Most a file sent may weigh: Messenger's and Signal's limit is about 100 MB, Session's 10 MB. */
const FILE_MOST: Record<MsgService, number> = { messenger: 100_000_000, signal: 100_000_000, session: 10_000_000 };

/** What each service is, said under the chat's name. */
function aboutOf(service: MsgService, encrypted: boolean): string {
  if (service === 'messenger') return encrypted ? t('Messenger · end-to-end encrypted, Meta knows who talks with whom') : t('Messenger · not end-to-end encrypted: Meta can read it');
  if (service === 'signal') return t('Signal · end-to-end encrypted, with phone numbers');
  return t('Session · end-to-end encrypted, no phone numbers, through onion routing');
}

/** A message in one line, for the menu and an answer's quote. */
function lineOf(m: Pick<MsgMessage, 'text' | 'attachments'>): string {
  if (m.text) return m.text;
  const a = m.attachments[0];
  if (!a) return '';
  if (a.kind === 'image') return t('Photo');
  if (a.kind === 'video') return t('Video');
  if (a.kind === 'audio') return a.title === 'voice' ? t('Voice message') : t('Audio');
  if (a.kind === 'sticker') return t('Sticker');
  return a.name || a.title || t('File');
}

export function MsgChatScreen({ service }: { service: MsgService }) {
  return (
    <ChatScreen chat={null} header>
      <MsgChat service={service} />
    </ChatScreen>
  );
}

function MsgChat({ service }: { service: MsgService }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  // In the computer's pane beside the list too (#215): what it shows comes from the pane there.
  const { key: given } = useScreenParams<{ key?: string }>();
  const back = useScreenBack();
  const key = typeof given === 'string' ? given : '';
  const [, setTick] = useState(0);
  useEffect(() => onMessengerChange(() => setTick((n) => n + 1)), []);
  // Until its messages are first asked for, an empty chat says it is loading, not that it has none.
  const [opening, setOpening] = useState(true);
  useEffect(() => {
    if (!key) return;
    setOpening(true);
    void msgOpenChat(service, key).finally(() => setOpening(false));
  }, [service, key]);
  // While it shows, what comes in it only sounds (lib/background.ts), and is read at once.
  const shown = useNetworkChatShown(key ? `${service}:${key}` : undefined);
  const state = messengerNow(service);
  const chat = state.threads[key];
  const unreadHere = !!chat?.unread;
  useEffect(() => {
    if (shown && key && unreadHere) void msgReadChat(service, key).catch(() => undefined);
  }, [shown, service, key, unreadHere]);
  const messages = state.messages[key] ?? [];
  // Signal only: someone's safety number changed here and it is not taken in yet.
  const keyChange = service === 'signal' && key ? signalNewOf(key) : null;
  // What of the thread is drawn: from the message `from` to its end, so a long chat does not draw all
  // it has each time anything of the engines changes (his 12-14: scrolling). At first the latest
  // THREAD_PAGE; THREAD_PAGE more each time it is scrolled up to its start. Fixed by its first
  // message, not a count: what comes at the end does not push one out at the top.
  const here = `${service}:${key}`;
  const [from, setFrom] = useState<{ chat: string; id: string } | null>(null);
  const fromAt = from?.chat === here ? messages.findIndex((m) => m.id === from.id) : -1;
  // Never fewer than the latest page, whatever came above the first drawn.
  const latest = Math.max(0, messages.length - THREAD_PAGE);
  const start = fromAt >= 0 ? Math.min(fromAt, latest) : latest;
  const windowed = start > 0 ? messages.slice(start) : messages;
  const windowFirst = windowed[0]?.id;
  useEffect(() => {
    if (windowFirst !== undefined && (from?.chat !== here || fromAt < 0)) setFrom({ chat: here, id: windowFirst });
  }, [here, windowFirst, from?.chat, fromAt]);
  // Drawn more above: what was in view stays in its place, moved down by what came above it.
  const view = useRef({ y: 0, tall: 0, lastY: null as number | null });
  const keep = useRef<{ y: number; tall: number } | null>(null);
  function drawMore() {
    if (start <= 0 || keep.current) return;
    const kept = { y: view.current.y, tall: view.current.tall };
    keep.current = kept;
    setFrom({ chat: here, id: messages[Math.max(0, start - THREAD_PAGE)].id });
    // Let go if the height did not change, so a message coming at the end later does not move the thread.
    setTimeout(() => {
      if (keep.current === kept) keep.current = null;
    }, 1000);
  }
  // Drawn first: the latest few, at once, then all of them two frames later (lib/first-paint.ts).
  const drawn = latestOf(windowed, useFirstPaint(here));
  // Each message's quote, found once for all of them, not by a search of the chat for each.
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // As the chat opens, what shows rises as a staircase, as in every chat (#222).
  const rise = useListRise(`${service}:${key}`, drawn.length > 0);
  const [draft, setDraft] = useState('');
  const [replyId, setReplyId] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // «+»: a file, or a sticker (the sheet below).
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  usePanelBack(adding, () => setAdding(false));
  const [stickering, setStickering] = useState(false);
  const stickerPlace = useMemo<StickerPlace | null>(() => {
    try {
      return { holder: 'space', ...currentSpace() };
    } catch {
      return null;
    }
  }, []);
  const [note, setNote] = useState('');
  const scroll = useRef<{ scrollToEnd(o?: { animated?: boolean }): void } | null>(null);
  const count = messages.length;
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: false });
  }, [count]);

  const fail = (e: unknown) => setNote(e instanceof Error ? e.message : String(e));
  const photos = usePhotoQuality();
  const voice = useVoiceCapture({ send: (audio) => sendVoice(audio), say: setNote });

  // «Through Tor» for this chat, which puts the whole account through Tor (one connection for all
  // its chats). For Messenger, first said that Meta may ask to confirm, or lock for a while, an
  // account that comes through Tor; stopped there, nothing changes and nothing goes.
  const chatTorOn = async () => {
    if (
      service === 'messenger' &&
      !msgChatTor(service, key) &&
      !(await confirm(t('Account through Tor'), t('The whole Messenger account then goes through Tor, not only this chat. Meta may ask to confirm, or lock for a while, an account that comes through Tor.')))
    )
      throw new Error(t('Not through Tor.'));
    await msgSetChatTor(service, key, true);
  };

  // Before what this chat sends goes without Tor: said once (lib/ip-warning.ts), with the account
  // through Tor (this chat's «Through Tor») as the way not to show the address.
  const sendGate = () =>
    accountThroughTor(msgTorNow(service), true)
      ? Promise.resolve(true)
      : ipGate({ network: SERVICE_NAMES[service], act: 'send', of: `${service}:${key}`, own: true }, { label: t('Account through Tor'), run: chatTorOn });

  /** Calls this chat's person on Signal, once the microphone (and the camera, for video) is allowed. */
  function startCall(video: boolean) {
    setNote('');
    void (async () => {
      // INVISIBLE (lib/modes.ts): no calls, and it is said before anything is asked.
      if (signalCallsNone()) throw new Error(callsOffNote());
      if (!(await ipGate({ network: 'Signal', act: 'call', of: `signal:${key}` }))) return;
      if (!(await callPermissions(video))) throw new Error(video ? t('Allow the microphone and the camera for a video call.') : t('Allow the microphone to call.'));
      // With the app's VPN on, where Signal's call cannot go through it, it goes around it: asked each time (lib/call-around-vpn.ts).
      const around = signalAroundVpn();
      if (around && !(await askAroundVpn())) return;
      await signalCallStart(key, video, around);
    })().catch(fail);
  }
  const answered = replyId ? messages.find((m) => m.id === replyId) : undefined;
  const menuMessage = menuFor ? messages.find((m) => m.id === menuFor) : undefined;

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    setNote('');
    try {
      if (!(await sendGate())) return;
      await msgSend(service, key, text, replyId ?? undefined);
      setDraft('');
      setReplyId(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // The engines take a file where they run (lib/msg-files.ts): it waits there until it went.
  async function sendBytes(bytes: Uint8Array, name: string, mime: string) {
    const out = await msgWriteOut(bytes, name);
    try {
      await msgSendFile(service, key, out.path, mime, name);
    } finally {
      await out.drop().catch(() => undefined);
    }
  }

  // A sticker, Erevos's own (drawn here) or one made from a photo: it goes as its picture, as a photo
  // goes, which every Messenger, Signal and Session app shows.
  async function sendSticker(picture: { bytes: Uint8Array; mime: string } | null) {
    setStickering(false);
    setNote('');
    try {
      if (!picture) throw new Error(t('This sticker\'s picture is gone.'));
      if (!(await sendGate())) return;
      setBusy(true);
      await sendBytes(picture.bytes, picture.mime === 'image/png' ? 'sticker.png' : 'sticker.jpg', picture.mime === 'image/png' ? 'image/png' : 'image/jpeg');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // A photo from the phone's photos or its camera, in the quality chosen for photos (as in the other chats).
  // "+" opens and closes the panel under the field; open, the end of the chat comes into view.
  function openAdding(open: boolean) {
    if (open) beforePanel();
    setAdding(open);
    if (open) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }

  async function sendPhoto(from: 'photos' | 'camera') {
    setAdding(false);
    setNote('');
    try {
      if (!(await sendGate())) return;
      const photo = await pickPhoto(from, photos.quality);
      if (!photo) return;
      setBusy(true);
      await sendBytes(photo.bytes, photo.name, photo.mime);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // A voice message: held on the microphone, sent when let go (components/matrix-voice.tsx), as a sound file.
  async function sendVoice(audio: Uint8Array) {
    setNote('');
    try {
      if (!(await sendGate())) return;
      setBusy(true);
      const { name, mime } = voiceNamed(audio);
      await sendBytes(audio, name, mime);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function sendFile() {
    setAdding(false);
    setNote('');
    try {
      if (!(await sendGate())) return;
      const picked = await pickFile(FILE_MOST[service]);
      if (!picked) return;
      setBusy(true);
      await sendBytes(picked.bytes, picked.name, mimeOfName(picked.name));
    } catch (e) {
      fail(e instanceof TooLargeError ? new Error(t('That file is too large for {service}.', { service: SERVICE_NAMES[service] })) : e);
    } finally {
      setBusy(false);
    }
  }

  function remove(m: MsgMessage) {
    const choices = m.mine
      ? [
          { text: t('Delete for everyone'), style: 'destructive' as const, onPress: () => void msgDelete(service, m.id, true).catch(fail) },
          { text: t('Delete for me'), onPress: () => void msgDelete(service, m.id, false).catch(fail) },
        ]
      : [{ text: t('Delete for me'), style: 'destructive' as const, onPress: () => void msgDelete(service, m.id, false).catch(fail) }];
    ask(t('Delete this message?'), '', [{ text: t('Cancel'), style: 'cancel' }, ...choices]);
  }

  const actions = (m: MsgMessage): MenuAction[] => [
    { title: t('Reply'), onPress: () => setReplyId(m.id) },
    ...(CAN_COPY && m.text ? [{ title: t('Copy'), onPress: () => void copyText(m.text) }] : []),
    { title: t('Delete'), danger: true, onPress: () => remove(m) },
  ];

  // A chat not on the list yet (opened from Facebook, or a person just tapped) shows at once, and
  // its messages come as they are asked for.
  if (!key || !state.signedIn) {
    return (
      <View style={{ flex: 1, padding: space.xl, gap: space.md, backgroundColor: colors.ground }}>
        <Text tone="muted">{key ? t('Not signed in to {service} on this phone.', { service: SERVICE_NAMES[service] }) : t('This chat is not here yet.')}</Text>
        <Button title={t('Open {service}', { service: SERVICE_NAMES[service] })} kind="secondary" compact onPress={() => router.push(`/${service}`)} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {/* The bar at the top stays while the chat scrolls, as in Erevos's own chats and Telegram's. */}
      <View style={{ backgroundColor: colors.ground }}>
        <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: space.xl - 4, paddingTop: space.sm, paddingBottom: space.xs, gap: space.xs }}>
          <Row>
            <Text variant="title" numberOfLines={2} style={{ flex: 1 }}>
              {chat?.name || SERVICE_NAMES[service]}
            </Text>
            {/* Signal's 1:1 calls (components/signal-call.tsx), where this build has them. */}
            {service === 'signal' && chat && !chat.group && SignalVideoView ? (
              <>
                <ShortcutTile label={t('Video call')} tint="blue" onPress={() => startCall(true)}>
                  <VideoSign />
                </ShortcutTile>
                <ShortcutTile label={t('Voice call')} tint="green" onPress={() => startCall(false)}>
                  <PhoneSign />
                </ShortcutTile>
              </>
            ) : null}
            {/* The chat's options (notifications, «Through Tor»), also beside the field (#54). */}
            {key ? (
              <IconButton label={t('Chat options')} onPress={() => setMore(true)}>
                <MoreIcon color={colors.text} />
              </IconButton>
            ) : null}
          </Row>
          {/* How it is protected, as every chat says it (#136, lib/protection-plus.ts). */}
          <ProtectionLabel level={msgProtection(service, chat?.encrypted ?? service !== 'messenger')} name={chat?.name || SERVICE_NAMES[service]} />
          <Text variant="caption" tone="muted">
            {aboutOf(service, chat?.encrypted ?? service !== 'messenger')}
          </Text>
          {service === 'session' && chat ? (
            chat.group ? (
              <SessionGroupButton chatKey={key} title={chat.name || SERVICE_NAMES.session} onLeft={back} />
            ) : (
              <SessionCallButtons chatKey={key} name={chat.name} onError={fail} />
            )
          ) : null}
        </View>
      </View>
      {/* Someone's safety number changed (Wire #187, lib/signal-device.ts): said over the messages until taken in. */}
      {keyChange ? (
        <View style={{ backgroundColor: colors.ground }}>
          <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: space.xl - 4, paddingBottom: space.sm }}>
            <View style={{ gap: space.xs, padding: space.md, borderRadius: 14, backgroundColor: colors.surface, borderLeftWidth: 4, borderLeftColor: colors.warning }}>
              <Text style={{ fontWeight: '700' }} color={colors.warning}>
                {'⛨ ' + t('New device')}
              </Text>
              <Text variant="caption" tone="muted">
                {keyChangeTold(keyChange.name || (chat?.group ? '' : (chat?.name ?? '')), keyChange.at)}
              </Text>
              <Row wrap>
                <TextButton title={t('It was them')} onPress={() => void signalNewSeen(key).catch(fail)} />
              </Row>
            </View>
          </View>
        </View>
      ) : null}
      <KeyboardAwareScrollView
        ref={scroll as never}
        style={{ flex: 1, backgroundColor: colors.ground }}
        contentContainerStyle={{ flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center', padding: space.xl - 4, paddingBottom: insets.bottom + space.xl, gap: space.md }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={space.xl}
        scrollEventThrottle={100}
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          // Near its start while going up (not as the chat opens, at its top until it goes to its end): more drawn.
          const y = event.nativeEvent.contentOffset.y;
          const up = view.current.lastY !== null && y < view.current.lastY;
          view.current.y = y;
          view.current.lastY = y;
          if (y < 40 && up) drawMore();
        }}
        onContentSizeChange={(_width: number, height: number) => {
          const before = keep.current;
          view.current.tall = height;
          if (!before || height === before.tall) return;
          keep.current = null;
          view.current.y = Math.max(0, before.y + height - before.tall);
          (scroll.current as unknown as { scrollTo?(o: { y: number; animated?: boolean }): void } | null)?.scrollTo?.({ y: view.current.y, animated: false });
        }}
      >
        {messages.length === 0 ? (
          <Text variant="caption" tone="faint">
            {opening ? t('Loading…') : t('No messages here yet.')}
          </Text>
        ) : null}
        {/* What is above what is drawn, also without a scroll (a keyboard, a screen reader). */}
        {start > 0 && drawn.length === windowed.length ? <TextButton title={t('Older messages')} onPress={drawMore} /> : null}
        <View style={{ gap: space.md }}>
          {drawn.map((m, i) => (
            <Fragment key={m.id}>
              {/* The day over the first message of each day, as in Erevos's own chats (#110). */}
              {newDayAt(drawn[i - 1]?.ms, m.ms) ? (
                <Arrive order={drawn.length - 1 - i} rise={rise}>
                  <DayMark at={m.ms} />
                </Arrive>
              ) : null}
              <Arrive order={drawn.length - 1 - i} rise={rise}>
                <Bubble service={service} message={m} group={!!chat?.group} mark={markOf(m, chat)} them={chat?.name ?? ''} quoted={m.replyTo ? (byId.get(m.replyTo.id) ?? null) : null} onMenu={() => setMenuFor(m.id)} onSign={(sign) => void msgReact(service, m.id, sign).catch(fail)} />
              </Arrive>
            </Fragment>
          ))}
        </View>
        {/* A short chat keeps the field at the bottom of the screen, not under its last message (#61). */}
        <View style={{ flexGrow: 1, marginTop: -space.md }} />
        {answered ? <Quote name={answered.mine ? t('You') : answered.name} line={lineOf(answered)} onClose={() => setReplyId(null)} /> : null}
        <NetworkTrouble network={SERVICE_NAMES[service]} problem={state.status === RECONNECTING ? t('Reconnecting…') : state.status} tryAgain={() => msgTryAgain(service)} settings={`/${service}`} />
        {note ? (
          <Text variant="caption" color={colors.danger}>
            {note}
          </Text>
        ) : null}
        {/* Signal: a chat a backup brought back that Signal no longer has is only to read (#68). */}
        {chat?.readOnly ? (
          <Text variant="caption" tone="muted">
            {t('This chat came back from a backup, and Signal no longer has it: it is only to read.')}
          </Text>
        ) : (
          <>
            <Row>
              {voice.recording ? (
                <View style={{ flex: 1 }}>
                  <RecordingLine />
                </View>
              ) : (
                <>
                  <IconButton label={adding ? t('Close') : t('Attach and more')} onPress={() => openAdding(!adding)} state={{ expanded: adding }} disabled={busy}>
                    {adding ? <CloseIcon color={colors.text} size={20} /> : <PlusIcon color={colors.text} size={20} />}
                  </IconButton>
                  <Input style={{ flex: 1 }} value={draft} onChangeText={setDraft} onFocus={() => setAdding(false)} placeholder={t('Message')} multiline />
                </>
              )}
              {/* The chat's options, beside the field, where a long chat keeps them in reach (#54, as #44). */}
              {key ? (
                <IconButton label={t('Chat options')} onPress={() => setMore(true)}>
                  <OptionsIcon color={colors.text} size={22} />
                </IconButton>
              ) : null}
              {draft.trim() && !voice.recording ? (
                <Button title={t('Send')} compact disabled={busy} loading={busy} onPress={() => void send()} />
              ) : (
                <MicButton voice={voice} disabled={busy} />
              )}
            </Row>
            {/* What "+" opens under the field, as in Erevos's own chats (#59). */}
            {adding && !voice.recording ? (
              <ComposerPanel
                encrypted={chat?.encrypted ?? service !== 'messenger'}
                quality={{ value: photos.quality, onChange: photos.choose }}
                tiles={[
                  { key: 'photo', title: t('Photo'), icon: 'photo', onPress: () => void sendPhoto('photos') },
                  ...(CAN_TAKE_PHOTOS ? [{ key: 'camera', title: t('Camera'), icon: 'camera' as const, onPress: () => void sendPhoto('camera') }] : []),
                  { key: 'file', title: t('File'), icon: 'file', onPress: () => void sendFile() },
                  ...(stickerPlace
                    ? [
                        {
                          key: 'sticker',
                          title: t('Sticker'),
                          icon: 'sticker' as const,
                          onPress: () => {
                            setAdding(false);
                            setStickering(true);
                          },
                        },
                      ]
                    : []),
                ]}
              />
            ) : null}
          </>
        )}
      </KeyboardAwareScrollView>
      <Sheet visible={more} onClose={() => setMore(false)} title={t('Chat options')}>
        <View style={{ gap: space.md }}>
          {/* Its own notifications, muted or with a sound of its own (lock/msg-own-data.ts). */}
          {key ? (
            <OptionList title={t('This chat')}>
              <NetworkChatNotify notify={msgNotifyOf(service, key)} calls={service !== 'messenger' && !chat?.group} onChange={(next) => msgSetNotify(service, key, next)} />
              {/* Export chat, as every other chat has it (lib/network-export.ts): the messages the chat shows here. */}
              <Button
                title={t('Export chat')}
                kind="secondary"
                compact
                onPress={() => {
                  setMore(false);
                  const name = chat?.name || SERVICE_NAMES[service];
                  void exportNetworkChat({
                    network: SERVICE_NAMES[service],
                    name,
                    read: async () => ({ messages: msgHistory(messengerNow(service).messages[key] ?? [], name, !!chat?.group), whole: true }),
                    say: setNote,
                  });
                }}
              />
            </OptionList>
          ) : null}
          {/* «Through Tor»: each service has one connection for all its chats, so it takes the whole account (lib/account-tor.ts). */}
          {key ? <ChatTorSwitch network={SERVICE_NAMES[service]} on={msgChatTor(service, key)} onChange={(on) => void (on ? chatTorOn() : msgSetChatTor(service, key, false)).catch(fail)} /> : null}
        </View>
      </Sheet>
      <XmppStickerSheet
        visible={stickering}
        onClose={() => setStickering(false)}
        place={stickerPlace}
        onPick={(sticker: OwnSticker) => void openOwnSticker(sticker).then((bytes) => sendSticker(bytes ? { bytes, mime: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' } : null), fail)}
        onBuiltIn={(sticker: StickerToSend) => void sendSticker(sticker)}
      />
      <MessageMenu
        visible={!!menuMessage}
        onClose={() => setMenuFor(null)}
        line={menuMessage ? lineOf(menuMessage) : ''}
        mine={!!menuMessage?.mine}
        reaction={menuMessage ? Object.entries(menuMessage.reactions).find(([who]) => who === 'me')?.[1] : undefined}
        onReact={menuMessage ? (emoji) => void msgReact(service, menuMessage.id, emoji).catch(fail) : undefined}
        actions={menuMessage ? actions(menuMessage) : []}
      />
    </View>
  );
}

// A Messenger picture or file goes through its engine while Messenger goes through Tor, and always
// on a computer (lib/msg-files.web.ts), never fetched by the app straight.
const mediaViaEngine = (service: MsgService) => service === 'messenger' && (MEDIA_ALWAYS_THROUGH_ENGINE || messengerMediaThroughTor());

/**
 * A picture of a chat: straight from its link, or, while Messenger goes through Tor, fetched by
 * its engine the same way (lib/messenger-store.ts messengerMedia), never by the app straight.
 */
function MsgImage({ service, url, label, height }: { service: MsgService; url: string; label: string; height: number }) {
  const { colors } = useTheme();
  const viaEngine = mediaViaEngine(service);
  const [uri, setUri] = useState<string | null>(viaEngine ? null : msgShown(url));
  useEffect(() => {
    if (!viaEngine) {
      setUri(msgShown(url));
      return;
    }
    let on = true;
    setUri(null);
    msgThroughEngine(url).then(
      (file) => on && setUri(file.uri),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [url, viaEngine]);
  // A word only after a few seconds without it (a slow network, the VPN down): not one that flashes by.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (uri) return;
    const timer = setTimeout(() => setSlow(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, [uri]);
  // While it comes, and until it is drawn, a quiet box of its size, with no words: «Through Tor…»
  // flashed by, even when it came through the VPN or straight (#222).
  const quiet = withAlpha(colors.text, 0.08);
  if (!uri)
    return (
      <View style={{ width: 220, height, borderRadius: 8, backgroundColor: quiet, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={label}>
        {slow ? (
          <Text variant="caption" tone="muted">
            {t('Fetching…')}
          </Text>
        ) : null}
      </View>
    );
  return <Image source={{ uri }} accessibilityLabel={label} style={{ width: 220, height, borderRadius: 8, backgroundColor: quiet }} resizeMode="cover" />;
}

// A file of a chat: a link someone shared opens as it is; a file is handed to the app the phone
// opens its kind with (a PDF reader), from memory (lib/open-with.ts): read where the engine keeps
// it (Signal, Session), or fetched, while Messenger goes through Tor by its engine. Where that
// cannot be, it is saved on the phone or opened from its link, as before.
async function openAttachment(service: MsgService, a: { url: string; link: string; name: string; title: string; mime: string }): Promise<void> {
  const name = a.name || a.title || 'file';
  if (a.link || !a.url) {
    if (a.link || a.url) await Linking.openURL(a.link || a.url);
    return;
  }
  const viaEngine = mediaViaEngine(service);
  const bytes = async (): Promise<Uint8Array> => {
    if (a.url.startsWith('file://')) return msgFileBytes(a.url);
    if (viaEngine) return (await msgThroughEngine(a.url)).bytes();
    const answer = await fetch(a.url);
    if (!answer.ok) throw new Error(t('The file could not be fetched.'));
    return new Uint8Array(await answer.arrayBuffer());
  };
  if (CAN_OPEN_FILE) {
    await openFileWith(name, a.mime, await bytes());
    return;
  }
  if (viaEngine || a.url.startsWith('file://')) {
    await saveBytes(name, a.mime, await bytes());
    return;
  }
  await Linking.openURL(a.url);
}

/** What the chat says of a changed safety number: what happened, what it usually is, and what to do if it was not expected. */
export function keyChangeTold(name: string, at: number, now = Date.now()): string {
  return t('{name}: the safety number changed; this phone learned it at {time}. It is usually a new phone or a new install. If you did not expect it, check in person or another way that it is them, before you write something private.', { name: name || t('This contact'), time: devicesWhen(at, now) });
}

// A message is drawn again only when what it shows changed, not each time anything of the engines
// changes or a letter is typed below it: what it does when held or a sign tapped stays the same for
// the same message, so those are not compared (as Telegram's, components/telegram-bubble.tsx).
const Bubble = memo(
  BubbleView,
  (a, b) => a.service === b.service && a.message === b.message && a.group === b.group && a.mark === b.mark && a.them === b.them && a.quoted === b.quoted,
);

function BubbleView({ service, message, group, mark, them, quoted, onMenu, onSign }: { service: MsgService; message: MsgMessage; group: boolean; mark: ReturnType<typeof markOf>; them: string; quoted: MsgMessage | null; onMenu: () => void; onSign: (sign: string) => void }) {
  const { colors, look } = useTheme();
  const mine = message.mine;
  const signs = Object.values(message.reactions);
  const time = new Date(message.ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // Clear view (Κ4): who and when above it, in words; under it no time and no ticks (lib/clear-plus.ts).
  const clear = look.clear;
  // Ours at the right, except in Clear view, where every message and its line start at the left (Κ4).
  // A Thread (components/thread-row.tsx): the time in the column at the left, who wrote it beside the dot, all from the left.
  const thread = threadOn(look);
  const flat = clear || thread;
  const right = mine && !flat;
  // The engine's own line that a safety number changed: a note in the app's language, not a message of theirs.
  if (isKeyNote(message.id)) {
    return (
      <Text variant="caption" color={colors.warning} style={{ alignSelf: flat ? 'flex-start' : 'center', textAlign: flat ? 'left' : 'center' }}>
        {'⛨ ' + keyChangeTold(message.name || them, message.ms)}
      </Text>
    );
  }
  return (
    <InThread on={thread} at={message.ms} mine={mine} who={mine ? t('You') : (group && message.name) || them} whoColor={group && !mine ? personInk(message.sender, colors) : undefined} onLongPress={onMenu}>
    <Pressable onLongPress={onMenu} delayLongPress={300} accessibilityRole="text" accessibilityHint={t('Hold for more')}>
      {clear ? <ClearWhoLine who={mine ? t('You') : (group && message.name) || them} when={time} where={msgWhere(mark)} /> : null}
      <View style={[thread ? { alignSelf: 'flex-start', padding: space.sm + 2, gap: 4 } : { alignSelf: right ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: space.sm + 2, gap: 4 }, softBubble(look.bubbles, colors, mine, look.chatView), group && !mine && !flat ? { borderLeftWidth: PERSON_EDGE, borderLeftColor: personInk(message.sender, colors) } : null]}>
        <BubbleInks mine={mine}>
          {group && !mine && message.name && !flat ? (
            <Text variant="caption" color={personInk(message.sender, colors)} style={{ fontWeight: '700' }}>
              {message.name}
            </Text>
          ) : null}
          {message.replyTo ? <Quote name={message.replyTo.name || (quoted?.mine ? t('You') : '')} line={quoted ? lineOf(quoted) : message.replyTo.text} /> : null}
          {message.forwarded ? (
            <Text variant="caption" tone="faint">
              {t('Forwarded')}
            </Text>
          ) : null}
          {message.attachments.map((a, i) =>
            a.missing ? (
              // A file the backup did not hold (#68): said, not an empty tile.
              <Text key={i} variant="caption" tone="faint">
                {t('{what}: not in the backup', { what: lineOf({ text: '', attachments: [a] }) })}
              </Text>
            ) : (a.kind === 'image' || a.kind === 'sticker') && a.url ? (
              <MsgImage key={i} service={service} url={a.url} label={a.kind === 'sticker' ? t('Sticker') : t('Photo')} height={a.w && a.h ? Math.min(320, (220 * a.h) / a.w) : 220} />
            ) : (
              <Pressable key={i} onPress={() => void openAttachment(service, a).catch((error: unknown) => ask(t('Open'), error instanceof Error ? error.message : String(error), [{ text: t('OK') }]))} accessibilityRole="link">
                <Text variant="label">{a.title && a.title !== 'voice' ? a.title : lineOf({ text: '', attachments: [a] })}</Text>
              </Pressable>
            ),
          )}
          {message.text ? (
            // In a Text: plain words with no link come back bare, and bare words outside a Text never show.
            <Text>
              <LinkedText text={message.text} />
            </Text>
          ) : null}
          {flat ? (
            message.edited || (thread && msgWhere(mark)) ? (
              <Text variant="caption" tone="faint">
                {[thread ? msgWhere(mark) : '', message.edited ? t('Edited') : ''].filter(Boolean).join('  ·  ')}
              </Text>
            ) : null
          ) : (
            <Text variant="caption" tone="faint">
              {time}
              {message.edited ? ` · ${t('edited')}` : ''}
              {mark ? ` ${marksText(mark)}` : ''}
            </Text>
          )}
        </BubbleInks>
      </View>
      {signs.length ? <Reactions signs={signs} mineSide={right} onSign={onSign} /> : null}
    </Pressable>
    </InThread>
  );
}
