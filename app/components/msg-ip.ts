// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { accountThroughTor } from '../lib/account-tor';
import { confirm } from '../lib/alert';
import { t } from '../lib/i18n';
import { SERVICE_NAMES, type MsgService } from '../lib/messenger';
import { messengerNow, msgChatTor, msgSetChatTor, msgTorNow } from '../lib/messenger-store';

import { ipGate } from './ip-warning';

// Signal's, Session's and Messenger's warning before this phone's internet address can be seen
// (lib/ip-warning.ts), the same in a chat (components/msg-chat.tsx) and in the one view of a person
// (app/person-chat.tsx, components/person-ways-plus.ts), as components/telegram-ip.ts is Telegram's.

/**
 * «Through Tor» for the chat `key`, which puts the whole account through Tor (one connection for
 * all its chats). For Messenger, first said that Meta may ask to confirm, or lock for a while, an
 * account that comes through Tor; stopped there, nothing changes and nothing goes.
 */
export async function msgTorOn(service: MsgService, key: string): Promise<void> {
  if (
    service === 'messenger' &&
    !msgChatTor(service, key) &&
    !(await confirm(t('Account through Tor'), t('The whole Messenger account then goes through Tor, not only this chat. Meta may ask to confirm, or lock for a while, an account that comes through Tor.')))
  )
    throw new Error(t('Not through Tor.'));
  await msgSetChatTor(service, key, true);
}

/** Whether the service can read what is written in the chat `key`: only Messenger, and there in any chat without its encryption. */
const serviceReads = (service: MsgService, key: string) => service === 'messenger' && messengerNow(service).threads[key]?.encrypted !== true;

/**
 * Before what the chat `key` sends goes without Tor: said once, with the account through Tor (the
 * chat's «Through Tor») as the way not to show the address. True to go on.
 */
export function msgSendGate(service: MsgService, key: string): Promise<boolean> {
  return accountThroughTor(msgTorNow(service), true)
    ? Promise.resolve(true)
    : ipGate({ network: SERVICE_NAMES[service], act: 'send', of: `${service}:${key}`, own: true, reads: serviceReads(service, key) }, { label: t('Account through Tor'), run: () => msgTorOn(service, key) });
}
