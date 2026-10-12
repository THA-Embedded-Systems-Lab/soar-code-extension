import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { findEntryScript } from '../../src/layout/layoutPaths.js';
import { parseStopPhaseText } from '../../src/debug/stopPhaseTreeProvider.js';
import { VisualSoarProject } from '../../src/server/visualSoarProject.js';

suite('entry script + stop phase', () => {
  test('finds _firstload.soar below the .vsa.json folder via the layout tree', () => {
    const project = {
      layout: {
        id: 'r',
        type: 'OPERATOR_ROOT',
        name: 'Agent',
        folder: 'Agent',
        children: [{ id: 'f', type: 'FILE_OPERATOR', name: '_firstload', file: '_firstload.soar' }],
      },
    } as unknown as VisualSoarProject;
    assert.strictEqual(
      findEntryScript(project, '/work/Agent-project'),
      path.join('/work/Agent-project', 'Agent', '_firstload.soar')
    );
  });

  test('works on a real legacy agent when the submodule is present', function () {
    const vsa = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../legacy-agents/Agents/BW-Hierarchical/BW-Hierarchical.vsa.json'
    );
    if (!fs.existsSync(vsa)) {
      this.skip();
    }
    const project = JSON.parse(fs.readFileSync(vsa, 'utf8')) as VisualSoarProject;
    const found = findEntryScript(project, path.dirname(vsa));
    assert.ok(found && fs.existsSync(found), `expected an existing file, got ${found}`);
  });

  test('parses the propose stop phase', () => {
    assert.strictEqual(parseStopPhaseText('Stop before propose'), 'propose');
    assert.strictEqual(parseStopPhaseText('Stop before apply'), 'apply');
  });
});
