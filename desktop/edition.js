// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Which edition this computer app is (docs/editions.md): the plain Erevos, or Erevos+ when its
 * package.json says `"erevosEdition": "plus"` (set-edition.mjs writes that before the build). Each is
 * an app of its own, side by side on the same computer: its own name, its own data folder and
 * keyring item, its own id on Windows, as app.erevos and app.erevos.plus are on a phone. None of
 * these may ever change for an edition, or it would start from an empty folder.
 */

const { erevosEdition } = require('./package.json');

const PLUS = erevosEdition === 'plus';

module.exports = {
  PLUS,
  /** The app's name: its menu, its window, its tray, its Keychain item ("… Safe Storage"). */
  NAME: PLUS ? 'Erevos+' : 'Erevos',
  /** Its data folder, in the system's folder for apps' data. */
  FOLDER: PLUS ? 'ErevosPlus' : 'Erevos',
  /** The build's appId (package.json), which Windows keeps its task bar by. */
  ID: PLUS ? 'app.erevos.plus' : 'app.erevos',
};
