// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Writes telegram-keys.json, the Telegram API id and hash Erevos+ on a computer gives TDLib
 * (telegram.js), from EREVOS_TG_API_ID and EREVOS_TG_API_HASH, the workflow's secrets
 * (.github/workflows/erevosgram.yml), as the phone's build takes them. Never in the repository
 * (.gitignore). Fails when either is missing or not one, so no Erevos+ goes out without Telegram.
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const apiId = Number(process.env.EREVOS_TG_API_ID);
const apiHash = (process.env.EREVOS_TG_API_HASH ?? '').trim();
if (!Number.isInteger(apiId) || apiId <= 0) throw new Error('EREVOS_TG_API_ID is missing, or not a number');
if (!/^[0-9a-f]{32}$/.test(apiHash)) throw new Error('EREVOS_TG_API_HASH is missing, or not one');
writeFileSync(fileURLToPath(new URL('./telegram-keys.json', import.meta.url)), `${JSON.stringify({ apiId, apiHash })}\n`, { mode: 0o600 });
console.log('telegram-keys.json written.');
