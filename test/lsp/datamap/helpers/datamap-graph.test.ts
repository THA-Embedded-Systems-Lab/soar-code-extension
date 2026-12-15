/**
 * buildDatamapGraph: high-level operators (those with a layout node + substate
 * datamap) must be classified apart from regular operators, and their
 * disconnected substate root must be reachable via a `substate` edge.
 */

import * as assert from 'assert';
import * as path from 'path';
import { buildDatamapGraph } from '../../../../src/datamap/datamapGraph.js';
import { DMVertex, LayoutNode, ProjectContext } from '../../../../src/server/visualSoarProject.js';

function makeContext(vertices: DMVertex[], children: LayoutNode[]): ProjectContext {
  const layout: LayoutNode = {
    id: 'root',
    type: 'OPERATOR_ROOT',
    name: 'root',
    folder: '.',
    children,
  };
  const datamapIndex = new Map(vertices.map(v => [v.id, v]));
  const layoutIndex = new Map<string, LayoutNode>([[layout.id, layout]]);
  children.forEach(c => layoutIndex.set(c.id, c));
  return {
    projectFile: 'x.vsa.json',
    project: { version: '6', datamap: { rootId: 'root', vertices }, layout },
    datamapIndex,
    layoutIndex,
  };
}

suite('buildDatamapGraph', () => {
  const vertices: DMVertex[] = [
    {
      id: 'root',
      type: 'SOAR_ID',
      outEdges: [
        { name: 'operator', toId: 'opA' },
        { name: 'operator', toId: 'opB' },
        { name: 'count', toId: 'int' },
      ],
    },
    { id: 'opA', type: 'SOAR_ID', outEdges: [{ name: 'name', toId: 'nameA' }] },
    { id: 'nameA', type: 'ENUMERATION', choices: ['plain-op'] },
    { id: 'opB', type: 'SOAR_ID', outEdges: [{ name: 'name', toId: 'nameB' }] },
    { id: 'nameB', type: 'ENUMERATION', choices: ['big-op'] },
    { id: 'int', type: 'INTEGER', min: 0 },
    { id: 'sub', type: 'SOAR_ID', outEdges: [{ name: 'superstate', toId: 'root' }] },
  ];
  const layout: LayoutNode[] = [
    { id: 'l1', type: 'OPERATOR', name: 'plain-op', file: 'plain-op.soar' },
    {
      id: 'l2',
      type: 'HIGH_LEVEL_OPERATOR',
      name: 'big-op',
      file: 'big-op.soar',
      folder: 'big-op',
      dmId: 'sub',
    },
  ];

  test('classifies high-level operators separately from regular ones', () => {
    const graph = buildDatamapGraph(makeContext(vertices, layout));
    const kind = (id: string) => graph.nodes.find(n => n.id === id)?.kind;
    assert.strictEqual(kind('root'), 'state');
    assert.strictEqual(kind('opA'), 'operator');
    assert.strictEqual(kind('opB'), 'high-level-operator');
    assert.strictEqual(kind('sub'), 'substate');
  });

  test('every attribute is its own row; id-valued rows own the graph edge', () => {
    const graph = buildDatamapGraph(makeContext(vertices, layout));
    const root = graph.nodes.find(n => n.id === 'root')!;
    assert.deepStrictEqual(
      root.rows.map(r => r.name),
      ['operator', 'operator', 'count']
    );
    const count = root.rows.find(r => r.name === 'count')!;
    assert.strictEqual(count.valueLabel, 'int [0..∞]');
    assert.strictEqual(count.targetId, undefined);
    // An id-valued row's id doubles as its edge id.
    const opRow = root.rows.find(r => r.targetId === 'opB')!;
    const edge = graph.edges.find(e => e.id === opRow.id)!;
    assert.deepStrictEqual([edge.source, edge.target, edge.kind], ['root', 'opB', 'child']);
    assert.strictEqual(graph.nodes.find(n => n.id === 'opB')!.title, 'operator: big-op');
  });

  test('links HLO to its substate root via a synthetic row; back-references are link edges', () => {
    const graph = buildDatamapGraph(makeContext(vertices, layout));
    const hlo = graph.nodes.find(n => n.id === 'opB')!;
    const sub = hlo.rows.find(r => r.name === 'substate')!;
    assert.strictEqual(sub.targetId, 'sub');
    assert.strictEqual(sub.edgeKind, 'substate');
    // ^superstate back-reference is a link edge, not a second node
    assert.ok(
      graph.edges.some(e => e.source === 'sub' && e.target === 'root' && e.kind === 'link')
    );
    assert.strictEqual(graph.nodes.filter(n => n.id === 'root').length, 1);
  });

  test('includes substates no operator leads to (impasse substates) as further roots', () => {
    const dm: DMVertex[] = [
      ...vertices,
      {
        id: 'tie',
        type: 'SOAR_ID',
        outEdges: [
          { name: 'superstate', toId: 'root' },
          { name: 'evaluation', toId: 'eval' },
        ],
      },
      { id: 'eval', type: 'SOAR_ID', outEdges: [] },
    ];
    const impasse: LayoutNode = {
      id: 'l3',
      type: 'HIGH_LEVEL_IMPASSE_OPERATOR',
      name: 'Impasse__Operator_Tie',
      file: 'Impasse__Operator_Tie.soar',
      folder: 'Impasse__Operator_Tie',
      dmId: 'tie',
    };
    const graph = buildDatamapGraph(makeContext(dm, [...layout, impasse]));
    const tie = graph.nodes.find(n => n.id === 'tie');
    assert.strictEqual(tie?.kind, 'substate');
    assert.strictEqual(tie?.title, 'Impasse__Operator_Tie (substate)');
    assert.ok(
      graph.nodes.some(n => n.id === 'eval'),
      'its own structure is included'
    );
    assert.ok(
      graph.edges.some(e => e.source === 'tie' && e.target === 'root' && e.kind === 'link')
    );
  });

  test('dangling edge is shown as a flagged row without an edge', () => {
    const broken: DMVertex[] = [
      { id: 'root', type: 'SOAR_ID', outEdges: [{ name: 'ghost', toId: 'nope' }] },
    ];
    const graph = buildDatamapGraph(makeContext(broken, []));
    assert.strictEqual(graph.edges.length, 0);
    assert.ok(graph.nodes[0].rows[0].valueLabel.includes('missing'));
  });

  test("attaches file/folder targets, scoped to the operator's own state", () => {
    const dm: DMVertex[] = [
      {
        id: 'root',
        type: 'SOAR_ID',
        outEdges: [
          { name: 'operator', toId: 'opR' },
          { name: 'operator', toId: 'opB' },
        ],
      },
      { id: 'opR', type: 'SOAR_ID', outEdges: [{ name: 'name', toId: 'nR' }] },
      { id: 'nR', type: 'ENUMERATION', choices: ['solve'] },
      { id: 'opB', type: 'SOAR_ID', outEdges: [{ name: 'name', toId: 'nB' }] },
      { id: 'nB', type: 'ENUMERATION', choices: ['big-op'] },
      { id: 'sub', type: 'SOAR_ID', outEdges: [{ name: 'operator', toId: 'opS' }] },
      { id: 'opS', type: 'SOAR_ID', outEdges: [{ name: 'name', toId: 'nS' }] },
      { id: 'nS', type: 'ENUMERATION', choices: ['solve'] },
    ];
    const root: LayoutNode = {
      id: 'lroot',
      type: 'OPERATOR_ROOT',
      name: 'agent',
      folder: 'agent',
      children: [
        { id: 'l-solve', type: 'OPERATOR', name: 'solve', file: 'solve.soar' },
        {
          id: 'l-big',
          type: 'HIGH_LEVEL_OPERATOR',
          name: 'big-op',
          file: 'big-op.soar',
          folder: 'big-op',
          dmId: 'sub',
          children: [{ id: 'l-inner', type: 'OPERATOR', name: 'solve', file: 'solve.soar' }],
        },
      ],
    };
    const layoutIndex = new Map<string, LayoutNode>();
    const index = (n: LayoutNode) => {
      layoutIndex.set(n.id, n);
      'children' in n && n.children?.forEach(index);
    };
    index(root);
    const ctx: ProjectContext = {
      projectFile: '/p/x.vsa.json',
      project: { version: '6', datamap: { rootId: 'root', vertices: dm }, layout: root },
      datamapIndex: new Map(dm.map(v => [v.id, v])),
      layoutIndex,
    };

    const graph = buildDatamapGraph(ctx);
    const paths = (id: string) => graph.nodes.find(n => n.id === id)!.targets.map(t => t.path);
    // Targets are native paths (backslashes on Windows), so build the expected ones the same way.
    const p = (...segments: string[]) => path.join('/p', ...segments);
    // Same operator name in two states resolves to each state's own file.
    assert.deepStrictEqual(paths('opR'), [p('agent', 'solve.soar')]);
    assert.deepStrictEqual(paths('opS'), [p('agent', 'big-op', 'solve.soar')]);
    // A high-level operator: its file lives beside it, its folder holds the substate.
    assert.deepStrictEqual(paths('opB'), [p('agent', 'big-op.soar'), p('agent', 'big-op')]);
    assert.deepStrictEqual(paths('sub'), [p('agent', 'big-op.soar'), p('agent', 'big-op')]);
    assert.deepStrictEqual(paths('root'), [p('agent')]);
    assert.strictEqual(graph.nodes.find(n => n.id === 'opB')!.targets[1].kind, 'folder');
  });
});
