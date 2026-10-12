import * as assert from 'assert';
import {
  mergeWmes,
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
});
