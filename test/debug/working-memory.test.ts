import * as assert from 'assert';
import {
  findRootIds,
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
    const open = buildWorkingMemoryGraph(cut);
    assert.strictEqual(open.nodes.find(n => n.id === 'O1')!.canReveal, true);
    assert.strictEqual(open.nodes.find(n => n.id === 'S1')!.canReveal, undefined);
    const done = buildWorkingMemoryGraph(cut, { revealed: new Set(['O1']) });
    assert.strictEqual(done.nodes.find(n => n.id === 'O1')!.canReveal, undefined);
  });
});
