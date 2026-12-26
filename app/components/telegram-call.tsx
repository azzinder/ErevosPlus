// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { plainError } from '../lib/error-text';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { askAroundVpnHere } from '../lib/call-around-road';
import { callPermissions } from '../lib/call-permissions';
import { callClock } from '../lib/calls';
import { t } from '../lib/i18n';
import { callsAroundVpn } from '../lib/modes';
import { onHiddenPlaceChange } from '../lib/hidden-contacts';
import { onActingWhere, type NetworkWhere } from '../lib/network-place';
import { nameOf } from '../lib/telegram';
import type { TgCall } from '../lib/telegram-calls';
import { shownTelegramCall, takeTelegramAnswer, telegramCallNameless } from '../lib/telegram-ring';
import { onTelegramChange, telegramAnswer, telegramCamera, telegramForgetCall, telegramHangUp, telegramMute, telegramNow, telegramSwitchCamera } from '../lib/telegram-store';
import { TelegramVideoView } from '../modules/erevos-telegram';
import { ClearAnswer, Round } from './call-screen';
import { CameraIcon, MicIcon, PhoneIcon, VideoIcon } from './icons';
import { CALL_ANSWER, CALL_END, CallEnd, CallGrid, Hangup, PlusCallLook } from './plus-call-look';
import { Text } from './ui';
import { telegramCallGate } from './telegram-ip';
import { useTheme } from '../theme/context';

// A Telegram voice or video call (lib/telegram-calls.ts) over whatever screen shows, for the space's account,
// and for a hidden place's while its hidden chats are open (lib/telegram-ring.ts, which rings for it too). It shows who calls
// or is called, how the call stands, its length while talking, and the four emoji of its key to
// compare with the other phone (the same four mean no one listens in, Telegram's own call
// encryption), with Answer and Decline while it rings and Mute and Hang up otherwise. A call that
// ended says why for a moment, then is forgotten. Mounted at the app's root next to the other calls
// (app/_layout.tsx).
//
// A video call rings with Answer with video beside Answer. While it goes on, the other phone's
// picture fills the screen once their camera is on, this phone's own shows small in a corner, and
// Camera turns ours on or off, Switch between the front and the back one. Either can be done in a
// voice call too, which then shows pictures. It looks as Erevos's own call screen does (#152,
// components/plus-call-look.tsx).

// How long a call that ended stays on the screen, milliseconds.
const ENDED_SHOWN = 2000;

/** How a call that ended says why. */
function endedWords(why: string): string {
  switch (why) {
    case 'missed':
      return t('Missed');
    case 'declined':
      return t('Declined');
    case 'hung up':
    case '':
      return t('Call ended');
    case 'disconnected':
      return t('Connection lost');
    default:
      return why;
  }
}

function stageWords(call: TgCall, now: number): string {
  switch (call.stage) {
    case 'ringing':
      return t('Incoming Telegram call');
    case 'calling':
      return t('Calling…');
    case 'connecting':
      return t('Connecting…');
    case 'talking':
      return callClock(Math.max(0, now - (call.since ?? now)));
    case 'ended':
      return endedWords(call.why);
  }
}

export function TelegramCallHost() {
  const [, setTick] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    const stopCalls = onTelegramChange(again);
    const stopWhere = onActingWhere(again);
    const stopPlace = onHiddenPlaceChange(again);
    return () => {
      stopCalls();
      stopWhere();
      stopPlace();
    };
  }, []);

  const shown = shownTelegramCall();
  const call = shown?.call;
  const talking = call?.stage === 'talking';
  const callId = call?.id;
  const ended = call?.stage === 'ended';
  const where = shown?.where;

  useEffect(() => {
    if (!talking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [talking, callId]);

  // An ended call is shown a moment, then forgotten.
  useEffect(() => {
    if (!ended || callId === undefined) return;
    const timer = setTimeout(() => telegramForgetCall(callId, where), ENDED_SHOWN);
    return () => clearTimeout(timer);
  }, [ended, callId, where]);

  if (!shown || !call) return null;
  return <TelegramCallScreen call={call} where={shown.where} now={now} />;
}

function TelegramCallScreen({ call, where, now }: { call: TgCall; where: NetworkWhere; now: number }) {
  const insets = useSafeAreaInsets();
  const { look } = useTheme();
  const [note, setNote] = useState('');
  const state = telegramNow(where).state;
  // Of someone kept in hidden chats, or in hidden chats left closed, no name (lib/telegram-ring.ts).
  const name = (!telegramCallNameless({ call, where }) && state && nameOf(state, call.userId)) || t('Telegram');
  const fail = (error: unknown) => setNote(plainError(error));

  function answer(camera: boolean) {
    setNote('');
    // Said once before a call (components/telegram-ip.ts): not going on leaves it ringing, to decline or answer.
    void telegramCallGate(call.userId, where)
      .then(async (go) => {
        if (!go) return;
        if (!(await callPermissions(camera))) return void (await telegramHangUp(call.id, where));
        // With the app's VPN on, the call goes around it: asked first; Cancel leaves it ringing (lib/call-around-vpn.ts).
        const around = callsAroundVpn();
        if (around && !(await askAroundVpnHere(true))) return;
        await telegramAnswer(call.id, where, camera, around);
      })
      .catch(fail);
  }

  // The hidden chats were opened to answer it, on the ring screen that named no one: answered at once.
  useEffect(() => {
    if (takeTelegramAnswer({ call, where })) answer(call.video && !!TelegramVideoView);
    // Asked again with each change of the call: the place can open before its call shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.id, call.stage, where]);

  function camera(on: boolean) {
    setNote('');
    void (async () => {
      if (on && !(await callPermissions(true))) throw new Error(t('Allow the camera to show yourself.'));
      await telegramCamera(on, where);
    })().catch(fail);
  }

  const ringing = call.stage === 'ringing';
  const over = call.stage === 'ended';
  // Pictures, once the call goes on: theirs full screen while their camera is on, ours small.
  const pictures = !!TelegramVideoView && !ringing && !over;
  const Video = TelegramVideoView;
  const theirs = pictures && !!Video && call.remoteVideo;
  const hangUp = () => void (async () => telegramHangUp(call.id, where))().catch(fail);
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <PlusCallLook
        name={name}
        status={stageWords(call, now)}
        pill={call.stage === 'talking' || call.stage === 'connecting' ? t('End-to-end encrypted') : undefined}
        live={call.stage === 'talking'}
        overVideo={theirs}
        going={!over}
        pictures={
          <>
            {theirs && Video ? <Video side="remote" style={StyleSheet.absoluteFill} /> : null}
            {pictures && Video && call.camera ? (
              <Video side="local" style={{ position: 'absolute', width: 108, height: 160, right: 16, top: insets.top + 16, borderRadius: 14, overflow: 'hidden', zIndex: 2 }} />
            ) : null}
          </>
        }
        below={
          <>
            {call.emojis.length > 0 && !over ? (
              <View style={{ alignItems: 'center', gap: 8, marginTop: 16 }}>
                <Text accessibilityLabel={call.emojis.join(' ')} style={{ fontSize: 40, lineHeight: 52, letterSpacing: 8 }}>
                  {call.emojis.join(' ')}
                </Text>
                <Text variant="caption" color="rgba(255,255,255,0.75)" style={{ textAlign: 'center', maxWidth: 420 }}>
                  {t('Compare these with the other phone: the same means no one listens in.')}
                </Text>
              </View>
            ) : null}
            {note ? (
              <Text variant="caption" color="#FF8A80" style={{ textAlign: 'center' }}>
                {note}
              </Text>
            ) : null}
          </>
        }
      >
        {over ? null : ringing && look.clear ? (
          // Clear view (Κ5), as Erevos's own calls: Answer large and filled, Decline framed and apart.
          <ClearAnswer onAnswer={() => answer(false)} onVideo={call.video && TelegramVideoView ? () => answer(true) : undefined} onDecline={hangUp} />
        ) : ringing ? (
          <CallGrid>
            <Round title={t('Decline')} color={CALL_END} icon={(c) => <Hangup color={c} />} size={72} onPress={hangUp} />
            <Round title={t('Answer')} color={CALL_ANSWER} icon={(c) => <PhoneIcon color={c} size={24} />} size={72} onPress={() => answer(false)} />
            {call.video && TelegramVideoView ? <Round title={t('Answer with video')} color={CALL_ANSWER} icon={(c) => <VideoIcon color={c} />} size={72} onPress={() => answer(true)} /> : null}
          </CallGrid>
        ) : (
          <>
            <CallGrid>
              <Round title={call.muted ? t('Unmute') : t('Mute')} on={call.muted} icon={(c) => <MicIcon color={c} />} onPress={() => void (async () => telegramMute(!call.muted, where))().catch(fail)} />
              {TelegramVideoView ? <Round title={t('Camera')} on={call.camera} icon={(c) => <VideoIcon color={c} />} onPress={() => camera(!call.camera)} /> : null}
              {TelegramVideoView && call.camera ? <Round title={t('Switch')} icon={(c) => <CameraIcon color={c} />} onPress={() => void (async () => telegramSwitchCamera(where))().catch(fail)} /> : null}
            </CallGrid>
            <CallEnd title={t('Hang up')} onPress={hangUp} />
          </>
        )}
      </PlusCallLook>
    </Modal>
  );
}
