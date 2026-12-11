import * as assert from 'assert';
import type { DatamapGraph, GraphNode } from '../../src/datamap/datamapGraph.js';
import { mergeMarks, traceGraph } from '../../src/webview/graphMarks.js';

function node(id: string, rowIds: string[]): GraphNode {
  return {
    id,
    title: id,
    kind: 'other',
    targets: [],
    rows: rowIds.map(r => ({ id: r, name: r, valueType: 'STRING', toId: '', valueLabel: '' })),
  };
}

suite('graph marks', () => {
  test('the stronger mark wins and the titles are joined', () => {
    const anchor = { kind: 'anchor' as const, title: 'anchor: a' };
    const key = { kind: 'key' as const, title: 'key element: b', ref: 'B', fact: 'f' };
    for (const merged of [mergeMarks(anchor, key), mergeMarks(key, anchor)]) {
      assert.strictEqual(merged.kind, 'key');
      assert.strictEqual(merged.ref, 'B');
      assert.strictEqual(merged.fact, 'f');
      assert.strictEqual(merged.title, 'key element: b\nanchor: a');
    }
    assert.deepStrictEqual(mergeMarks(undefined, anchor), anchor);
  });

  test('support keeps the reference of a weaker mark when it has none', () => {
    const merged = mergeMarks({ kind: 'anchor', ref: 'A' }, { kind: 'support' });
    assert.strictEqual(merged.kind, 'support');
    assert.strictEqual(merged.ref, 'A');
  });

  test('trace only keeps marked rows, their targets and marked nodes', () => {
    const graph: DatamapGraph = {
      rootId: 'S1',
      nodes: [
        node('S1', ['S1::a::X1', 'S1::b::X2', 'S1::c::1']),
        node('X1', ['X1::d::2']),
        node('X2', ['X2::e::3']),
        node('X3', ['X3::f::4']),
      ],
      edges: [
        { id: 'S1::a::X1', source: 'S1', target: 'X1', kind: 'child' },
        { id: 'S1::b::X2', source: 'S1', target: 'X2', kind: 'child' },
      ],
    };
    const trace = traceGraph(graph, {
      rows: { 'S1::a::X1': { kind: 'anchor' }, 'S1::c::1': { kind: 'key' } },
      nodes: { X3: { kind: 'support' } },
    });
    assert.deepStrictEqual(
      trace.nodes.map(n => [n.id, n.rows.map(r => r.id)]),
      [
        ['S1', ['S1::a::X1', 'S1::c::1']],
        ['X1', []],
        ['X3', []],
      ]
    );
    assert.deepStrictEqual(
      trace.edges.map(e => e.id),
      ['S1::a::X1']
    );
  });
});
