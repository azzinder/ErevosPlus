// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// «On a computer for a while» in Erevos+ (pwa/pc/, checks/pc-page.check.ts has the page itself): its
// page asks to open Erevos+ on the phone, that page is the one the phone names, and the guide says that
// the other networks' chats are not there.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { GUIDE_SOURCES } from '../guide/sources';
import { editionSource } from '../lib/guide';
import { PC_ADDRESS, PC_PAGE, pageMissing, pcPageOf } from '../lib/pc-page';
import { LPHL_WEB } from '../lib/servers';

const PWA = path.join(import.meta.dirname, '..', '..', 'pwa');
const dir = mkdtempSync(path.join(tmpdir(), 'pc-page-plus-'));
after(() => rmSync(dir, { recursive: true, force: true }));

type Words = Record<string, unknown> & { steps: string[] };
/** Each language's words, by its code. */
type Module = { LANGUAGES: Record<string, Words> };

test('the page of Erevos+ asks to open Erevos+ on the phone, and says all else as it is', async () => {
  const [from, out] = [path.join(dir, 'from'), path.join(dir, 'out')];
  mkdirSync(path.join(from, 'core'), { recursive: true });
  writeFileSync(path.join(from, 'index.html'), '<!doctype html><html><head><meta charset="utf-8" /></head><body><script src="/x.js" defer></script></body></html>');
  for (const name of ['x.js', 'core/erevos_ffi.js', 'core/erevos_ffi_bg.wasm']) writeFileSync(path.join(from, name), name);
  execFileSync(process.execPath, [path.join(PWA, 'build.mjs'), from, out, '--no-element-call', '--edition', 'plus'], { stdio: 'pipe' });
  const load = async (file: string) => (await import(pathToFileURL(file).href)) as Module;
  const built = path.join(out, 'pc', 'words.js');
  const [here, there] = [await load(built), await load(path.join(PWA, 'pc', 'words.js'))];
  const rest = (words: Words) => JSON.stringify({ ...words, steps: words.steps.slice(1) }, (_key, value: unknown) => (typeof value === 'function' ? String(value) : value));
  assert.equal(Object.keys(there.LANGUAGES).length, 8);
  for (const [lang, theirs] of Object.entries(there.LANGUAGES)) {
    const ours = here.LANGUAGES[lang];
    assert.match(ours.steps[0], /\bErevos\+(?!\+)/, lang);
    assert.equal(ours.steps[0].replace('Erevos+', 'Erevos'), theirs.steps[0], lang);
    assert.equal(rest(ours), rest(theirs), lang);
  }
  // Named with the hash of what is served, not of its source.
  const hash = createHash('sha256').update(readFileSync(built)).digest('hex').slice(0, 16);
  assert.ok(readFileSync(path.join(out, 'pc', 'pc.js'), 'utf8').includes(`'/pc/words.js?${hash}'`));
});

test("the phone names, and asks for, the page of Erevos+'s own web app", async () => {
  // Where build.mjs says each edition's web app is.
  const origins = /option\('--origin', plus \? '(https:[^']+)' : '(https:[^']+)'\)/.exec(readFileSync(path.join(PWA, 'build.mjs'), 'utf8'));
  assert.ok(origins);
  const [, plus, plain] = origins;
  assert.notEqual(plus, plain);
  assert.equal(plain, LPHL_WEB);
  assert.equal(PC_PAGE, `${plus}/pc`);
  assert.equal(PC_ADDRESS, `${plus.slice('https://'.length)}/pc`);
  let asked = '';
  await pageMissing((async (url: string) => ((asked = url), new Response(null))) as unknown as typeof fetch);
  assert.equal(asked, `${plus}/pc/pc.js`);
  assert.equal(pcPageOf('erevos', LPHL_WEB), `${plain}/pc`);
  // A community's own server has one web app, whatever the edition.
  for (const edition of ['plus', 'erevos'] as const) assert.equal(pcPageOf(edition, 'https://erevos.community.example'), 'https://erevos.community.example/pc');
});

test("the guide says in Erevos+ alone, in every language, that the other networks' chats do not show there", () => {
  const says = {
    en: 'Chats of the other networks do not show there.',
    el: 'Οι συνομιλίες των άλλων δικτύων δεν φαίνονται εκεί.',
    de: 'Chats der anderen Netze erscheinen dort nicht.',
    es: 'Los chats de las otras redes no aparecen allí.',
    fr: 'Les discussions des autres réseaux ne s’y affichent pas.',
    it: 'Le chat delle altre reti lì non si vedono.',
    pt: 'As conversas das outras redes não aparecem lá.',
    sh: 'Razgovori drugih mreža tamo se ne vide.',
  };
  for (const [lang, line] of Object.entries(says)) {
    const source = GUIDE_SOURCES[lang as keyof typeof GUIDE_SOURCES];
    assert.ok(editionSource(source, 'plus').includes(line), lang);
    for (const edition of ['erevos', 'lite'] as const) assert.ok(!editionSource(source, edition).includes(line), `${lang} ${edition}`);
  }
});
