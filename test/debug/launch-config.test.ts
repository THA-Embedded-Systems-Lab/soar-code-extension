/**
 * The debug configurations the extension offers for launch.json (package.json `debuggers`).
 */

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { ACTIVE_PROJECT_LOADER_COMMAND } from '../../src/debug/soarSmlDebugAdapter.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.resolve(here, '../../package.json'), 'utf8'));
const soarDebugger = manifest.contributes.debuggers.find((d: any) => d.type === 'soar-sml');

/** What VS Code inserts for a string in a snippet body: `^` marks raw snippet text. */
function insertedText(value: string): string {
  const snippet = value.startsWith('^') ? value.slice(1) : JSON.stringify(value);
  return snippet
    .replace(/(?<!\\)\$\{\d+:([^}]*)\}/g, '$1') // ${1:default}
    .replace(/(?<!\\)\$\{([^}]*)\}/g, '$1') // unknown snippet variable: only its name is inserted
    .replace(/\\\$/g, '$');
}

suite('launch.json templates', () => {
  const inserted = (label: string): string => {
    const snippet = soarDebugger.configurationSnippets.find((s: any) => s.label === label);
    assert.ok(snippet, `snippet "${label}" exists`);
    return JSON.parse(insertedText(snippet.body.sourceFile));
  };

  test('"Start Agent" keeps ${workspaceFolder} and points to a loader script', () => {
    // _firstload.soar only holds settings: sourcing it alone loads no productions.
    assert.strictEqual(inserted('Soar: Start Agent'), '${workspaceFolder}/my-agent.soar');
  });

  test('"Start Active Project" uses the loader command, as snippet and initial configuration', () => {
    const expected = `\${command:${ACTIVE_PROJECT_LOADER_COMMAND}}`;
    assert.strictEqual(inserted('Soar: Start Active Project'), expected);
    assert.strictEqual(soarDebugger.initialConfigurations[0].sourceFile, expected);
  });
});
