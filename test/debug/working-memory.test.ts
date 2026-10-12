import * as assert from 'assert';
import {
  diffWmes,
  findRootIds,
  wmeRowId,
  mergeWmes,
  normalizePrintLine,
  parseWmesFromXml,
  WorkingMemorySnapshot,
} from '../../src/debug/workingMemory.js';
import { buildWorkingMemoryGraph } from '../../src/debug/workingMemoryGraph.js';

const XML =
  '<sml><result>' +
  '<wme attr="operator" id="S1" tag="20" valtype="id" value="O1"></wme>' +
  '<wme attr="name" id="O1" tag="21" valtype="string" value="move-block"></wme>' +
  '<wme attr="count" id="O1" tag="22" valtype="int" value="3"></wme>' +
  '<wme attr="top-state" id="S1" tag="14" valtype="id" value="S1" />' +
  '<wme attr="type" id="S1" tag="1" valtype="string" value="a &amp; b"></wme>' +
  '<wme attr="superstate" id="S2" tag="30" valtype="id" value="S1"></wme>' +
  '<wme attr="name" id="S2" tag="31" valtype="string" value="sub"></wme>' +
  '<arg param="message" type="string">(ignored)</arg></result></sml>';

suite('working memory', () => {
  test('parses wme elements and decodes entities', () => {
    const wmes = parseWmesFromXml(XML);
    assert.strictEqual(wmes.length, 7);
    assert.deepStrictEqual(wmes[0], {
      timetag: 20,
      id: 'S1',
      attr: 'operator',
      value: 'O1',
      valtype: 'id',
    });
    assert.strictEqual(wmes[4].value, 'a & b');
  });

  test('mergeWmes dedupes by timetag and sorts', () => {
    const wmes = parseWmesFromXml(XML);
    const merged = mergeWmes(wmes.slice(0, 4), wmes.slice(2));
    assert.strictEqual(merged.length, 7);
    assert.deepStrictEqual(
      merged.map(w => w.timetag),
      [1, 14, 20, 21, 22, 30, 31]
    );
  });

  test('graph: node kinds, rows, child vs link edges', () => {
    const snapshot: WorkingMemorySnapshot = {
      agent: 'soar',
      states: ['S1', 'S2'],
      wmes: parseWmesFromXml(XML),
    };
    const graph = buildWorkingMemoryGraph(snapshot);
    assert.strictEqual(graph.readOnly, true);
    assert.strictEqual(graph.rootId, 'S1');
    const kinds = Object.fromEntries(graph.nodes.map(n => [n.id, n.kind]));
    assert.deepStrictEqual(kinds, { S1: 'state', S2: 'substate', O1: 'operator' });
    assert.strictEqual(graph.nodes.find(n => n.id === 'O1')!.title, 'O1 · move-block');
    const edge = (id: string) => graph.edges.find(e => e.id === id)!;
    assert.strictEqual(edge('S1::operator::O1').kind, 'child');
    assert.strictEqual(edge('S1::top-state::S1').kind, 'link');
    assert.strictEqual(edge('S2::superstate::S1').kind, 'link');
    const count = graph.nodes.find(n => n.id === 'O1')!.rows.find(r => r.name === 'count')!;
    assert.strictEqual(count.valueLabel, '3');
    assert.strictEqual(count.valueType, 'INTEGER');
    assert.strictEqual(count.targetId, undefined);
  });

  test('normalizePrintLine adds --internal and rejects non-print commands', () => {
    assert.strictEqual(normalizePrintLine('print <o> -d 3'), 'print --internal <o> -d 3');
    assert.strictEqual(normalizePrintLine('  print -i I1 -d 5 '), 'print -i I1 -d 5');
    assert.throws(() => normalizePrintLine('run 5'));
    assert.throws(() => normalizePrintLine('print s1; run'));
    assert.throws(() => normalizePrintLine('print s1\nrun'));
  });

  test('findRootIds ignores self references and finds the top of a print', () => {
    const wmes = parseWmesFromXml(XML);
    assert.deepStrictEqual(findRootIds(wmes.filter(w => w.id === 'O1')), ['O1']);
    assert.deepStrictEqual(findRootIds(wmes.filter(w => w.id !== 'S2')), ['S1']);
  });

  test('graph: print views seed from rootIds; cut-off identifiers offer reveal', () => {
    const wmes = parseWmesFromXml(XML);
    const view: WorkingMemorySnapshot = {
      agent: 'soar',
      states: ['S1', 'S2'],
      rootIds: ['O1'],
      wmes: wmes.filter(w => w.id === 'O1'),
    };
    const g = buildWorkingMemoryGraph(view);
    assert.deepStrictEqual(
      g.nodes.map(n => n.id),
      ['O1']
    );
    assert.strictEqual(g.nodes[0].kind, 'operator');

    const cut: WorkingMemorySnapshot = {
      agent: 'soar',
      states: ['S1'],
      wmes: parseWmesFromXml(XML).filter(w => w.id === 'S1'),
    };
    const open = buildWorkingMemoryGraph(cut, { foldEmpty: false });
    assert.strictEqual(open.nodes.find(n => n.id === 'O1')!.canReveal, true);
    assert.strictEqual(open.nodes.find(n => n.id === 'S1')!.canReveal, undefined);
    const done = buildWorkingMemoryGraph(cut, { foldEmpty: false, revealed: new Set(['O1']) });
    assert.strictEqual(done.nodes.find(n => n.id === 'O1')!.canReveal, undefined);
  });

  test('parses the acceptable-preference marker of proposed operators', () => {
    const wmes = parseWmesFromXml(
      '<wme attr="operator" id="S2" preference="+" tag="32" valtype="id" value="O1"></wme>' +
        '<wme attr="operator" id="S2" tag="33" valtype="id" value="O1"></wme>'
    );
    assert.strictEqual(wmes[0].preference, '+');
    assert.strictEqual(wmes[1].preference, undefined);
    assert.notStrictEqual(wmeRowId(wmes[0]), wmeRowId(wmes[1]));
  });

  test('diffWmes: content-based, keeps retracted WMEs', () => {
    const wme = (timetag: number, attr: string, value: string) =>
      ({ timetag, id: 'S1', attr, value, valtype: 'string' }) as const;
    const prev = [wme(1, 'a', 'x'), wme(2, 'b', 'y')];
    // `a` re-created with a new timetag: not a change. `b` retracted, `c` new.
    const curr = [wme(9, 'a', 'x'), wme(10, 'c', 'z')];
    const diff = diffWmes(prev, curr);
    assert.deepStrictEqual([...diff.added], ['S1::c::z']);
    assert.deepStrictEqual([...diff.removed], ['S1::b::y']);
    assert.strictEqual(diff.wmes.length, 3);
  });

  test('graph: change marks, proposals and counts', () => {
    const wmes = parseWmesFromXml(
      '<wme attr="operator" id="S1" preference="+" tag="5" valtype="id" value="O1"></wme>' +
        '<wme attr="name" id="O1" tag="6" valtype="string" value="go"></wme>' +
        '<wme attr="old" id="S1" tag="2" valtype="string" value="v"></wme>'
    );
    const diff = {
      added: new Set(['S1::operator::O1 +', 'O1::name::go']),
      removed: new Set(['S1::old::v']),
    };
    const g = buildWorkingMemoryGraph({ agent: 'soar', states: ['S1'], wmes }, { diff });
    assert.deepStrictEqual(g.changes, { added: 2, removed: 1 });
    const s1 = g.nodes.find(n => n.id === 'S1')!;
    const op = s1.rows.find(r => r.name === 'operator')!;
    assert.strictEqual(op.proposal, true);
    assert.strictEqual(op.valueLabel, '+');
    assert.strictEqual(op.change, 'added');
    assert.strictEqual(s1.rows.find(r => r.name === 'old')!.change, 'removed');
    assert.strictEqual(g.edges.find(e => e.id === op.id)!.proposal, true);
    assert.strictEqual(g.nodes.find(n => n.id === 'O1')!.change, 'added');
    assert.strictEqual(
      buildWorkingMemoryGraph({ agent: 'soar', states: ['S1'], wmes }).changes,
      undefined
    );
  });

  test('graph: identifiers without known contents fold into the parent row', () => {
    const cut: WorkingMemorySnapshot = {
      agent: 'soar',
      states: ['S1'],
      wmes: parseWmesFromXml(XML).filter(w => w.id === 'S1'),
    };
    const g = buildWorkingMemoryGraph(cut);
    // O1 has no known contents: no node, no edge, but a reveal button on the row.
    assert.deepStrictEqual(
      g.nodes.map(n => n.id),
      ['S1']
    );
    const op = g.nodes[0].rows.find(r => r.name === 'operator')!;
    assert.strictEqual(op.revealId, 'O1');
    assert.strictEqual(op.targetId, undefined);
    assert.strictEqual(op.valueLabel, 'O1');
    assert.strictEqual(
      g.edges.some(e => e.id === op.id),
      false
    );
    // Self references still get their (link) edge: S1 has contents.
    assert.ok(g.edges.some(e => e.id === 'S1::top-state::S1'));

    // Revealed but still empty: plain "(empty)" value, no more button.
    const revealed = buildWorkingMemoryGraph(cut, { revealed: new Set(['O1']) });
    const row = revealed.nodes[0].rows.find(r => r.name === 'operator')!;
    assert.strictEqual(row.revealId, undefined);
    assert.strictEqual(row.valueLabel, 'O1 (empty)');

    // Once its contents are known it becomes a normal node with an edge.
    const full = buildWorkingMemoryGraph({ ...cut, wmes: parseWmesFromXml(XML) });
    assert.ok(full.nodes.some(n => n.id === 'O1'));
    assert.strictEqual(full.nodes[0].rows.find(r => r.name === 'operator')!.revealId, undefined);
  });
});
