// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { t } from '../lib/i18n';
import { useColors } from '../theme/context';

import { Button, Card, Row, Text } from './ui';

// One card, alike in every network of Erevos+ (Telegram, Matrix, XMPP, Signal, Session, Messenger),
// for a connection that has a problem: what happened, whether the chats are safe, «Try again», and,
// in a chat, the way to the account's screen where the connection is set.

/** The network's connection problem as a card; nothing when there is none. */
export function NetworkTrouble({
  network,
  problem,
  tryAgain,
  settings,
  needsYou = false,
  fix,
}: {
  /** The network's name, as it shows: Telegram, Matrix, XMPP, Signal, Session, Messenger. */
  network: string;
  /** What the network's store says went wrong; empty when nothing did. */
  problem: string;
  /** Makes the next try now (lib/*-store.ts …TryAgain). */
  tryAgain: () => void | Promise<void>;
  /** The account's screen, from a chat: «Connection settings» opens it. */
  settings?: Parameters<typeof router.push>[0];
  /** Only the person can fix it (sign in again): said so, with no «Try again» and no waiting line. */
  needsYou?: boolean;
  /** With `needsYou`: what the person does about it, where the problem's own words do not say. */
  fix?: string;
}) {
  const colors = useColors();
  const [trying, setTrying] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  if (!problem) return null;

  const again = () => {
    if (trying) return;
    setTrying(true);
    // Shown as trying for a moment at least, so the tap is seen even when the answer is at once.
    const least = new Promise((resolve) => setTimeout(resolve, 1500));
    void Promise.all([Promise.resolve(tryAgain()).catch(() => undefined), least]).finally(() => {
      if (alive.current) setTrying(false);
    });
  };

  if (needsYou) {
    return (
      <Card style={{ borderColor: colors.danger }}>
        <Text variant="bodyStrong">{`⚠️ ${t('{network} needs you', { network })}`}</Text>
        <Text selectable>{problem}</Text>
        {fix ? <Text>{fix}</Text> : null}
        <Text variant="caption">{t('Trying again does not fix this. The chats already here stay on this phone, encrypted.')}</Text>
        {settings ? (
          <Row wrap>
            <Button title={t('Open {network}', { network })} compact onPress={() => router.push(settings)} />
          </Row>
        ) : null}
      </Card>
    );
  }

  return (
    <Card style={{ borderColor: colors.danger }}>
      <Text variant="bodyStrong">{`⚠️ ${t('{network} is not connected', { network })}`}</Text>
      <Text variant="caption" tone="muted" selectable>
        {t('What happened: {problem}', { problem })}
      </Text>
      <Text variant="caption">{t('The chats already here stay on this phone, encrypted. Messages sent to you meanwhile usually wait on its servers and come when it connects again.')}</Text>
      <Row wrap>
        <Button title={trying ? t('Trying…') : t('Try again')} compact disabled={trying} onPress={again} />
        {settings ? <Button title={t('Connection settings')} kind="secondary" compact onPress={() => router.push(settings)} /> : null}
      </Row>
    </Card>
  );
}
