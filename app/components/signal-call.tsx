// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { plainError } from '../lib/error-text';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { askAroundVpn } from '../lib/call-around-vpn';
import { callPermissions } from '../lib/call-permissions';
import { callClock } from '../lib/calls';
import { t } from '../lib/i18n';
import {
  onMessengerChange,
  signalAnswer,
  signalAroundVpn,
  signalCallNow,
  signalCamera,
  signalFlip,
  signalForgetCall,
  signalHangUp,
  signalMute,
  signalSpeakerChosen,
} from '../lib/messenger-store';
import { signalCallTalks, type SignalCall } from '../lib/signal-calls';
import { callAudio } from '../modules/erevos-call';
import { SignalVideoView } from '../modules/erevos-messenger';
import { ClearAnswer, Round } from './call-screen';
import { CameraIcon, MicIcon, PhoneIcon, SpeakerIcon, VideoIcon } from './icons';
import { CALL_ANSWER, CALL_END, CallEnd, CallGrid, Hangup, PlusCallLook } from './plus-call-look';
import { Text } from './ui';
import { useTheme } from '../theme/context';

// A Signal voice or video call in Erevos+ (lib/signal-calls.ts) over whatever screen shows: who
// calls or is called, how the call stands, its length while talking, with Answer and Decline while
// it rings and Mute, Speaker, Camera and Hang up otherwise. It rings with the phone's ringtone, and
// in the background with the call notice over the lock screen, as Erevos's own calls do
// (modules/erevos-call); the sound goes through the earpiece or the loudspeaker the same way. A
// call that ended says why for a moment, then is forgotten. Mounted at the app's root next to the
// other calls (app/_layout.tsx).
//
// In a video call the other phone's picture fills the screen once their camera is on, this phone's
// own shows small in a corner; Camera turns ours on or off, Switch between the front and the back
// one. Either can be done in a voice call too, which then shows pictures. It looks as Erevos's own
// call screen does (#152, components/plus-call-look.tsx).

// How long a call that ended stays on the screen, milliseconds.
const ENDED_SHOWN = 2000;

// A ringtone or notice that fails does not stop the call screen.
const audio = (job: () => void) => {
  try {
    job();
  } catch {
    // The call goes on without it.
  }
};

function endedWords(why: string): string {
  switch (why) {
    case 'declined':
      return t('Declined');
    case 'busy':
      return t('Busy');
    case 'no answer':
      return t('No answer');
    case 'missed':
      return t('Missed call');
    case 'disconnected':
      return t('Connection lost');
    default:
      return t('Call ended');
  }
}

function stageWords(call: SignalCall, now: number): string {
  switch (call.stage) {
    case 'ringing':
      return t('Incoming Signal call');
    case 'calling':
      return t('Calling…');
    case 'reconnecting':
      return t('Reconnecting…');
    case 'talking':
      return callClock(Math.max(0, now - (call.since ?? now)));
    case 'ended':
      return endedWords(call.why);
  }
}

export function SignalCallHost() {
  const [, setTick] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => onMessengerChange(() => setTick((n) => n + 1)), []);
  const call = signalCallNow();
  const talking = signalCallTalks(call);
  const callId = call?.id;
  const ended = call?.stage === 'ended';
  const ringing = call?.stage === 'ringing';
  const outgoing = !!call?.outgoing;

  useEffect(() => {
    if (!talking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [talking, callId]);

  // Theirs rings, with the notice over the lock screen when Erevos is not in front; ours goes on
  // without a ring of ours (their phone rings).
  useEffect(() => {
    if (!ringing) return;
    audio(() => callAudio?.ring?.(!!call?.video, AppState.currentState !== 'active'));
    audio(() => callAudio?.showOverLock?.(true));
    return () => audio(() => callAudio?.stopRinging?.());
    // One ring per call that rings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringing, callId]);

  // The sound of the call: set up as it begins (ours at once, theirs once answered), back after.
  const soundOn = useRef(false);
  const wantSound = !!call && !ended && (talking || (outgoing && call.stage === 'calling'));
  useEffect(() => {
    if (wantSound && !soundOn.current) {
      soundOn.current = true;
      audio(() => callAudio?.start(!!call?.speaker));
    } else if (!wantSound && soundOn.current) {
      soundOn.current = false;
      audio(() => callAudio?.stop());
      audio(() => callAudio?.showOverLock?.(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantSound]);
  useEffect(
    () => () => {
      if (soundOn.current) audio(() => callAudio?.stop());
    },
    [],
  );

  // An ended call is shown a moment, then forgotten.
  useEffect(() => {
    if (!ended || callId === undefined) return;
    const timer = setTimeout(() => signalForgetCall(callId), ENDED_SHOWN);
    return () => clearTimeout(timer);
  }, [ended, callId]);

  if (!call) return null;
  return <SignalCallScreen call={call} now={now} />;
}

function SignalCallScreen({ call, now }: { call: SignalCall; now: number }) {
  const insets = useSafeAreaInsets();
  const { look } = useTheme();
  const [note, setNote] = useState('');
  const name = call.name || t('Signal');
  const fail = (error: unknown) => setNote(plainError(error));

  function answer(camera: boolean) {
    setNote('');
    void callPermissions(camera)
      .then(async (granted) => {
        if (!granted) return signalHangUp();
        // Where Signal's call cannot go through the app's VPN, it goes around it: asked first; Cancel leaves it ringing (lib/call-around-vpn.ts).
        const around = signalAroundVpn();
        if (around && !(await askAroundVpn(true))) return;
        return signalAnswer(camera, around);
      })
      .catch(fail);
  }

  function camera(on: boolean) {
    setNote('');
    void (async () => {
      if (on && !(await callPermissions(true))) throw new Error(t('Allow the camera to show yourself.'));
      await signalCamera(on);
    })().catch(fail);
  }

  function speaker(on: boolean) {
    signalSpeakerChosen(on);
    audio(() => callAudio?.setSpeaker(on));
  }

  const ringing = call.stage === 'ringing';
  const over = call.stage === 'ended';
  const Video = SignalVideoView;
  // Pictures, once the call goes on: theirs full screen while their camera is on, ours small.
  const pictures = !!Video && !ringing && !over;
  const theirs = pictures && call.remoteVideo;
  const hangUp = () => void signalHangUp().catch(fail);
  const secured = call.stage === 'talking' || call.stage === 'reconnecting' || (call.stage === 'calling' && call.outgoing);
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <PlusCallLook
        name={name}
        status={stageWords(call, now)}
        pill={secured ? (call.video ? t('Signal video call · end-to-end encrypted') : t('Signal voice call · end-to-end encrypted')) : undefined}
        live={call.stage === 'talking'}
        overVideo={!!theirs}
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
          note ? (
            <Text variant="caption" color="#FF8A80" style={{ textAlign: 'center' }}>
              {note}
            </Text>
          ) : null
        }
      >
        {over ? null : ringing && look.clear ? (
          // Clear view (Κ5), as Erevos's own calls: Answer large and filled, Decline framed and apart.
          <ClearAnswer onAnswer={() => answer(false)} onVideo={call.video && Video ? () => answer(true) : undefined} onDecline={hangUp} />
        ) : ringing ? (
          <CallGrid>
            <Round title={t('Decline')} color={CALL_END} icon={(c) => <Hangup color={c} />} size={72} onPress={hangUp} />
            <Round title={t('Answer')} color={CALL_ANSWER} icon={(c) => <PhoneIcon color={c} size={24} />} size={72} onPress={() => answer(false)} />
            {call.video && Video ? <Round title={t('Answer with video')} color={CALL_ANSWER} icon={(c) => <VideoIcon color={c} />} size={72} onPress={() => answer(true)} /> : null}
          </CallGrid>
        ) : (
          <>
            <CallGrid>
              <Round title={call.muted ? t('Unmute') : t('Mute')} on={call.muted} icon={(c) => <MicIcon color={c} />} onPress={() => void signalMute(!call.muted).catch(fail)} />
              <Round title={t('Speaker')} on={call.speaker} icon={(c) => <SpeakerIcon color={c} />} onPress={() => speaker(!call.speaker)} />
              {Video ? <Round title={t('Camera')} on={call.camera} icon={(c) => <VideoIcon color={c} />} onPress={() => camera(!call.camera)} /> : null}
              {Video && call.camera ? <Round title={t('Switch')} icon={(c) => <CameraIcon color={c} />} onPress={() => void signalFlip().catch(fail)} /> : null}
            </CallGrid>
            <CallEnd title={t('Hang up')} onPress={hangUp} />
          </>
        )}
      </PlusCallLook>
    </Modal>
  );
}
