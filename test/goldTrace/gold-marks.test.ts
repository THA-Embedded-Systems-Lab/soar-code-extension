import * as assert from 'assert';
import { buildWorkingMemoryGraph, instanceRowId } from '../../src/debug/workingMemoryGraph.js';
import type { Wme } from '../../src/debug/workingMemory.js';
import {
  buildGoldGraph,
  elementForRow,
  landingOf,
  marksFor,
  nodeOfRow,
  showsIn,
  spanLanes,
  type GoldElementView,
  type GoldMemory,
} from '../../src/goldTrace/goldMarks.js';

function wme(id: string, attr: string, value: string, preference?: string): Wme {
  const valtype = /^([A-Z]\d+|smem:@\d+)$/.test(value) ? 'id' : 'string';
  return { timetag: 0, id, attr, value, valtype, ...(preference ? { preference } : {}) };
}

function element(
  identity: string,
  kind: GoldElementView['kind'],
  target: GoldElementView['target'],
  fact?: string
): GoldElementView {
  return { identity, type: 'wme', kind, text: identity, element: {}, target, fact };
}

const memory: GoldMemory = {
  agent: 'arithmetic-smem',
  view: 'now',
  states: ['S1'],
  wmes: [
    wme('S1', 'operator', 'O2', '+'),
    wme('S1', 'operator', 'O2'),
    wme('O2', 'name', 'add'),
    wme('S1', 'fact', 'L7'),
    wme('L7', 'digit', '4'),
  ],
  ltis: [
    wme('smem:@4', 'digit', '4'),
    wme('smem:@4', 'next', 'smem:@5'),
    wme('smem:@5', 'digit', '5'),
  ],
  links: { L7: 'smem:@4' },
  episodes: 3,
  cycle: 4,
};

suite('gold trace marks', () => {
  test('an element shows in its view: now, its stretch of episodes, semantic memory if shown', () => {
    assert.ok(showsIn({ view: 'now', row: 'r' }, 'now', false));
    assert.ok(!showsIn({ view: 'now', row: 'r' }, 2, false));
    const episodes = { view: 'episode' as const, episode: 2, first: 2, last: 3, row: 'r' };
    assert.deepStrictEqual(
      ['now', 1, 2, 3, 4].map(v => showsIn(episodes, v as 'now' | number, false)),
      [false, false, true, true, false]
    );
    assert.ok(showsIn({ view: 'episode', episode: 5 }, 5, false), 'no stretch: its own episode');
    assert.ok(showsIn({ view: 'smem', row: 'r' }, 7, true));
    assert.ok(!showsIn({ view: 'smem', row: 'r' }, 'now', false));
    assert.ok(!showsIn({ view: 'cycle', cycle: 3 }, 'now', true));
  });

  test('marks: by row, the strongest kind, the identity as reference except for anchors', () => {
    const marks = marksFor(
      [
        element('a', 'anchor', { view: 'now', row: 'S1::fact::L7' }),
        element('k', 'key', { view: 'now', row: 'S1::fact::L7' }, 'f1'),
        element('s', 'support', { view: 'now', row: 'O2::name::add' }),
        element('x', 'anchor', { view: 'now', row: 'O2::name::add2' }),
        element('n', 'key', { view: 'now', node: 'O9' }),
        element('e', 'key', { view: 'episode', episode: 2, row: 'id0::a::1' }),
        element('c', 'key', { view: 'cycle', cycle: 3 }),
      ],
      'now',
      true
    );
    assert.deepStrictEqual(Object.keys(marks.rows).sort(), [
      'O2::name::add',
      'O2::name::add2',
      'S1::fact::L7',
    ]);
    assert.strictEqual(marks.rows['S1::fact::L7'].kind, 'key');
    assert.strictEqual(marks.rows['S1::fact::L7'].ref, 'k');
    assert.strictEqual(marks.rows['S1::fact::L7'].fact, 'f1');
    assert.strictEqual(marks.rows['O2::name::add2'].ref, undefined);
    assert.strictEqual(marks.nodes!.O9.kind, 'key');
  });

  test('an item opens at its strongest element in view, else at its strongest episode', () => {
    const now = element('w', 'support', { view: 'now', row: 'S1::fact::L7' });
    const ep = element('e', 'key', {
      view: 'episode',
      episode: 7,
      first: 5,
      last: 9,
      row: 'id0::a::1',
    });
    const ep2 = element('f', 'anchor', { view: 'episode', episode: 2, row: 'id0::b::2' });
    const smem = element('s', 'key', { view: 'smem', row: 'smem:@4::digit::4' });
    const log = element('c', 'key', { view: 'cycle', cycle: 3 });
    assert.deepStrictEqual(landingOf([log, now, ep], 'now', false), {
      view: 'now',
      row: 'S1::fact::L7',
      node: undefined,
    });
    assert.deepStrictEqual(landingOf([now, smem], 'now', true).row, 'smem:@4::digit::4');
    assert.deepStrictEqual(landingOf([log, ep2, ep], 'now', false), {
      view: 7,
      row: 'id0::a::1',
      node: undefined,
    });
    assert.deepStrictEqual(landingOf([log, ep], 6, false).view, 6, 'in the stretch: stay');
    assert.deepStrictEqual(landingOf([log], 'now', false), { view: 'now' });
  });

  test('a row stands for a wme now, an episode-wme in an episode, an smem-wme in semantic memory', () => {
    assert.deepStrictEqual(elementForRow(memory, 'S1::operator::O2 +'), {
      type: 'wme',
      id: 'S1',
      attr: 'operator',
      value: 'O2 +',
    });
    assert.deepStrictEqual(elementForRow({ ...memory, view: 2 }, 'O2::name::add'), {
      type: 'episode-wme',
      episode: 2,
      id: 'O2',
      attr: 'name',
      value: 'add',
    });
    assert.deepStrictEqual(elementForRow(memory, 'smem:@4::next::smem:@5'), {
      type: 'smem-wme',
      lti: '@4',
      attr: 'next',
      value: '@5',
    });
    assert.strictEqual(elementForRow(memory, instanceRowId('L7', 'smem:@4')), null);
    assert.strictEqual(nodeOfRow('smem:@4::next::smem:@5'), 'smem:@4');
  });

  test('the graph of a view draws semantic memory with instance edges only when asked', () => {
    const graph = buildGoldGraph(memory, true);
    const lti = graph.nodes.find(n => n.id === 'smem:@4')!;
    assert.strictEqual(lti.kind, 'lti');
    assert.strictEqual(lti.title, '@4 (smem)');
    assert.ok(graph.nodes.some(n => n.id === 'smem:@5'));
    const instance = graph.edges.find(e => e.kind === 'instance')!;
    assert.deepStrictEqual([instance.source, instance.target], ['L7', 'smem:@4']);
    const row = graph.nodes.find(n => n.id === 'L7')!.rows.find(r => r.edgeKind === 'instance')!;
    assert.ok(row.synthetic);
    assert.strictEqual(row.id, instance.id);

    const plain = buildGoldGraph(memory, false);
    assert.ok(!plain.nodes.some(n => n.id.startsWith('smem:')));
    assert.ok(!plain.edges.some(e => e.kind === 'instance'));
    // Memory is read whole: no identifier offers to reveal more.
    assert.ok(!plain.nodes.some(n => n.rows.some(r => r.revealId)));
  });
});

suite('episode bar spans', () => {
  test('overlapping spans go side by side, the others share a lane, at most four lanes', () => {
    const span = (first: number, last: number) => ({ first, last, kind: 'support' as const });
    const laid = spanLanes([
      span(5, 9),
      span(1, 149),
      span(10, 12),
      span(6, 6),
      span(7, 7),
      span(8, 8),
    ]);
    assert.deepStrictEqual(
      laid.map(({ span: s, lane }) => [s.first, s.last, lane]),
      [
        [1, 149, 0],
        [5, 9, 1],
        [6, 6, 2],
        [7, 7, 2],
        [8, 8, 2],
        [10, 12, 1],
      ]
    );
    const many = spanLanes([span(1, 9), span(1, 9), span(1, 9), span(1, 9), span(1, 9)]);
    assert.deepStrictEqual(
      many.map(l => l.lane),
      [0, 1, 2, 3, 3]
    );
  });
});

suite('buildWorkingMemoryGraph options', () => {
  const snapshot = {
    agent: 'a',
    states: ['S1'],
    wmes: [wme('S1', 'x', 'X1'), wme('X1', 'name', 'thing'), wme('Q1', 'y', '1')],
  };

  test('kinds override, extra seeds start their own trees, titles come from titleOf', () => {
    const graph = buildWorkingMemoryGraph(snapshot, {
      kinds: { X1: 'lti' },
      extraSeeds: ['Q1'],
      titleOf: id => `<${id}>`,
    });
    assert.deepStrictEqual(
      graph.nodes.map(n => [n.id, n.kind, n.title]),
      [
        ['S1', 'state', '<S1>'],
        ['Q1', 'other', '<Q1>'],
        ['X1', 'lti', '<X1> · thing'],
      ]
    );
  });

  test('an instance link is drawn only to a node of the graph, and never to itself', () => {
    const graph = buildWorkingMemoryGraph(snapshot, {
      extraSeeds: ['Q1'],
      links: { X1: 'Q1', S1: 'Q9', Q1: 'Q1' },
    });
    assert.deepStrictEqual(
      graph.edges.filter(e => e.kind === 'instance').map(e => e.id),
      [instanceRowId('X1', 'Q1')]
    );
  });
});
