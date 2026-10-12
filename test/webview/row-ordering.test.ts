import * as assert from 'assert';
import { orderRanksByRows } from '../../src/webview/rowOrdering.js';

suite('orderRanksByRows', () => {
  test('orders children by the row their edge leaves from', () => {
    // dagre put B above A, but the parent's row for A is above the row for B.
    const nodes = [
      { id: 'P', x: 0, y: 0, height: 200 },
      { id: 'B', x: 300, y: 0, height: 40 },
      { id: 'A', x: 300, y: 100, height: 40 },
    ];
    const edges = [
      { source: 'P', target: 'A', sourceOffset: 40 },
      { source: 'P', target: 'B', sourceOffset: 120 },
    ];
    const top = orderRanksByRows(nodes, edges, 10);
    assert.ok(top.get('A')! < top.get('B')!);
    assert.ok(top.get('B')! >= top.get('A')! + 40 + 10 - 1e-9, 'gap kept');
  });

  test('ignores back and self edges and keeps unanchored nodes', () => {
    const nodes = [
      { id: 'P', x: 0, y: 0, height: 100 },
      { id: 'C', x: 300, y: 20, height: 40 },
    ];
    const edges = [
      { source: 'C', target: 'P', sourceOffset: 10 },
      { source: 'P', target: 'P', sourceOffset: 10 },
    ];
    const top = orderRanksByRows(nodes, edges, 10);
    assert.strictEqual(top.get('P'), 0);
    assert.strictEqual(top.get('C'), 20);
  });

  test('link edges from several sources pull a shared target between them', () => {
    const nodes = [
      { id: 'S1', x: 0, y: 0, height: 100 },
      { id: 'S2', x: 0, y: 300, height: 100 },
      { id: 'T', x: 300, y: 500, height: 40 },
    ];
    const edges = [
      { source: 'S1', target: 'T', sourceOffset: 50 },
      { source: 'S2', target: 'T', sourceOffset: 50 },
    ];
    const top = orderRanksByRows(nodes, edges, 10);
    assert.ok(top.get('T')! > 50 && top.get('T')! < 350);
  });
});
