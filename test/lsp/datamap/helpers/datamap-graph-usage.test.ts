/**
 * buildGraphUsage: per-row rule-usage status + the productions behind it.
 * Row keys must equal GraphRow ids so the webview can overlay them.
 */

import * as assert from 'assert';
import { buildGraphUsage } from '../../../../src/datamap/datamapGraphUsage.js';
import { buildDatamapGraph } from '../../../../src/datamap/datamapGraph.js';
import { SoarParser } from '../../../../src/server/soarParser.js';
import { DMVertex, LayoutNode, ProjectContext } from '../../../../src/server/visualSoarProject.js';

const vertices: DMVertex[] = [
  {
    id: 'root',
    type: 'SOAR_ID',
    outEdges: [
      { name: 'both', toId: 'e1' },
      { name: 'only-tested', toId: 'e2' },
      { name: 'only-created', toId: 'e3' },
      { name: 'stale', toId: 'e4' },
      { name: 'superstate', toId: 'root' },
    ],
  },
  { id: 'e1', type: 'ENUMERATION', choices: ['x'] },
  { id: 'e2', type: 'ENUMERATION', choices: ['x'] },
  { id: 'e3', type: 'ENUMERATION', choices: ['x'] },
  { id: 'e4', type: 'ENUMERATION', choices: ['x'] },
];

const layout: LayoutNode = { id: 'l', type: 'OPERATOR_ROOT', name: 'r', folder: '.', children: [] };
const context: ProjectContext = {
  projectFile: 'x.vsa.json',
  project: { version: '6', datamap: { rootId: 'root', vertices }, layout },
  datamapIndex: new Map(vertices.map(v => [v.id, v])),
  layoutIndex: new Map([[layout.id, layout]]),
};

const rules = `
sp {test*rule
   (state <s> ^both x ^only-tested x)
-->
   (<s> ^both y ^only-created x)
}
`;

suite('buildGraphUsage', () => {
  const doc = new SoarParser().parse('rules.soar', rules, 0);
  const usage = buildGraphUsage(context.project, context.datamapIndex, [doc]);
  const id = (name: string, to: string) => `root::${name}::${to}`;

  test('classifies each attribute row', () => {
    assert.strictEqual(usage.status[id('both', 'e1')], 'ok');
    assert.strictEqual(usage.status[id('only-tested', 'e2')], 'tested-not-created');
    assert.strictEqual(usage.status[id('only-created', 'e3')], 'created-not-tested');
    assert.strictEqual(usage.status[id('stale', 'e4')], 'unused');
    assert.strictEqual(usage.status[id('superstate', 'root')], 'architectural');
  });

  test('status keys match the graph row ids', () => {
    const graph = buildDatamapGraph(context);
    for (const row of graph.nodes[0].rows) {
      assert.ok(row.id in usage.status, `no usage for row ${row.id}`);
    }
  });

  test('records which productions test and create an attribute name', () => {
    assert.deepStrictEqual(
      usage.byName['both'].tested.map(r => r.production),
      ['test*rule']
    );
    assert.deepStrictEqual(
      usage.byName['both'].created.map(r => r.production),
      ['test*rule']
    );
    assert.strictEqual(usage.byName['both'].tested[0].uri, 'rules.soar');
    assert.strictEqual(usage.byName['only-tested'].created.length, 0);
    assert.strictEqual(usage.byName['stale'].tested.length, 0);
  });
});
