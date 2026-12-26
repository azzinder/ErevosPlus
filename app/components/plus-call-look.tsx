// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { press } from '../lib/haptics';
import { CORNER } from '../lib/own-picture';
import { useMotion, useTheme } from '../theme/context';
import { Halo } from './halo';
import { PhoneIcon } from './icons';
import { OwnPicture } from './own-picture';
import { Silk } from './silk';
import { Text } from './ui';

// The look of Erevos+'s Telegram and Signal calls (components/telegram-call.tsx, signal-call.tsx),
// the same as Erevos's own call screen (#152, components/call-screen.tsx): the Silk in the
// edition's accent behind a voice call, the face large in a halo, how the call is encrypted in a
// small pill at the top, and the buttons (call-screen.tsx Round, with their pictures) on a pane of
// glass at the bottom, three to a line, End wide and red under them. Over the other phone's picture
// the Silk and the face give way to it, and the glass is darker so the words read. Our own camera's
// picture is small, in the top corner until a finger takes it elsewhere (own-picture.tsx, #279).

// The ground under the Silk: dark, whatever the look, as every call screen is.
export const CALL_GROUND = '#131118';
// The face's size, and the colours of Answer and End, as on Erevos's call screen.
const FACE = 148;
export const CALL_ANSWER = '#22A559';
export const CALL_END = '#E5484D';

/** The first letter of each of the first two words of a name, for the face. */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? '')
    .join('');
}

export function PlusCallLook({ name, status, pill, live, overVideo, going, theirs, own, below, children }: {
  name: string;
  /** How the call stands, or its length. */
  status: string;
  /** How the call is encrypted, in the pill at the top, while it connects or goes on. */
  pill?: string;
  /** The pill's dot: green once the call talks, amber before. */
  live: boolean;
  /** Their picture fills the screen. */
  overVideo: boolean;
  /** Not ended: the Silk drifts and the halo breathes, where motion is on. */
  going: boolean;
  /** Their picture, under the words. */
  theirs?: ReactNode;
  /** Our own camera's picture, small, over all else: what is given fills it. */
  own?: ReactNode;
  /** Under how the call stands: Telegram's emoji, a call's error. */
  below?: ReactNode;
  /** The buttons, on the pane of glass; none once the call ended. */
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const motion = useMotion();
  // How high the pane of buttons is, with what is kept clear under it; and where our own small
  // picture was taken to, for as long as the call lasts.
  const [trayHigh, setTrayHigh] = useState(200);
  const ownSpot = useRef(CORNER);
  // Another call can come while this one still shows how it ended: its picture starts in the corner.
  useEffect(() => {
    if (!going) ownSpot.current = CORNER;
  }, [going]);
  return (
    <View style={styles.screen}>
      {overVideo ? null : <Silk ground={CALL_GROUND} accent={colors.primary} dark moving={motion && going} />}
      {theirs}
      {own ? (
        <OwnPicture spot={ownSpot} top={insets.top} bottom={trayHigh}>
          {own}
        </OwnPicture>
      ) : null}
      <View style={[styles.top, { paddingTop: insets.top + 12 }]} pointerEvents="box-none">
        {pill && !overVideo ? (
          <View style={styles.pill}>
            <View style={[styles.dot, { backgroundColor: live ? '#3DD68C' : '#F5B83D' }]} />
            <Text variant="caption" color="rgba(255,255,255,0.78)" numberOfLines={1}>
              {pill}
            </Text>
          </View>
        ) : null}
        {overVideo ? null : (
          <View style={styles.face}>
            <Halo size={FACE} breathing={going}>
              <View style={[styles.initials, { backgroundColor: colors.primary }]}>
                <Text variant="title" color="#FFFFFF" style={styles.initialsText}>
                  {initialsOf(name)}
                </Text>
              </View>
            </Halo>
          </View>
        )}
        <Text variant="title" color="#FFFFFF" style={[styles.shadow, styles.center, overVideo ? null : styles.name]} numberOfLines={2}>
          {name}
        </Text>
        <Text variant="body" color="rgba(255,255,255,0.8)" style={[styles.shadow, styles.time]} accessibilityLiveRegion="polite">
          {status}
        </Text>
        {pill && overVideo ? (
          <Text variant="caption" color="rgba(255,255,255,0.6)" style={styles.shadow}>
            {pill}
          </Text>
        ) : null}
        {below}
      </View>
      {children ? (
        <View style={[styles.trayPlace, { paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none" onLayout={(e) => setTrayHigh(e.nativeEvent.layout.height)}>
          <View style={[styles.tray, overVideo ? styles.trayOverVideo : null]}>{children}</View>
        </View>
      ) : null}
    </View>
  );
}

/** The buttons of a call, three to a line. */
export function CallGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/** The handset hung up: the phone's picture turned. */
export function Hangup({ color }: { color: string }) {
  return (
    <View style={{ transform: [{ rotate: '135deg' }] }}>
      <PhoneIcon color={color} size={24} />
    </View>
  );
}

/** End, wide and red under the buttons. */
export function CallEnd({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => {
        press();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.end, { opacity: pressed ? 0.8 : 1 }]}
    >
      <Hangup color="#FFFFFF" />
      <Text variant="label" color="#FFFFFF" style={{ fontSize: 16 }}>
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CALL_GROUND },
  top: { alignItems: 'center', gap: 8, paddingHorizontal: 24 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  face: { marginTop: 36, marginBottom: 18 },
  initials: { width: FACE, height: FACE, borderRadius: FACE / 2, alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 52, lineHeight: 64 },
  name: { fontSize: 32, lineHeight: 40 },
  center: { textAlign: 'center' },
  time: { fontVariant: ['tabular-nums'] },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  trayPlace: { position: 'absolute', left: 14, right: 14, bottom: 0, alignItems: 'center' },
  tray: {
    width: '100%',
    maxWidth: 520,
    paddingTop: 14,
    paddingBottom: 18,
    paddingHorizontal: 10,
    borderRadius: 34,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
  },
  trayOverVideo: { backgroundColor: 'rgba(12,10,16,0.55)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignSelf: 'stretch', rowGap: 14 },
  end: {
    marginTop: 18,
    width: 200,
    height: 62,
    borderRadius: 31,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: CALL_END,
  },
});
