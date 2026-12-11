/**
 * Pure (no `vscode`) part of the gold trace viewer: the payloads of the helper
 * (`scripts/gold_viewer.py` of explainable-soar-agents), the marks a gold trace puts on the
 * graph of one view, the gold element a graph row stands for, and the graph of a view.
 */

import type { DatamapGraph, GraphNodeKind } from '../datamap/datamapGraph.js';
import type { Wme } from '../debug/workingMemory.js';
import { buildWorkingMemoryGraph } from '../debug/workingMemoryGraph.js';
import { mergeMarks, type GraphMarks, type MarkKind } from '../webview/graphMarks.js';

/** Working memory now (the snapshot), or episode n of episodic memory. */
export type GoldView = 'now' | number;

/** Where an element shows: its view and, in the graph, its row (or node). */
export interface GoldTarget {
  view: 'now' | 'episode' | 'smem' | 'cycle' | 'rule' | 'datamap' | 'list';
  row?: string;
  node?: string;
  /** episode-wme: the episode it was annotated in, and the stretch of episodes that hold it. */
  episode?: number;
  first?: number;
  last?: number;
  cycle?: number;
  rule?: string;
}

export interface GoldElementView {
  identity: string;
  type: string;
  kind: MarkKind;
  fact?: string | null;
  added?: Record<string, string> | null;
  text: string;
  element: Record<string, unknown>;
  target: GoldTarget;
}

/* eslint-disable @typescript-eslint/naming-convention -- the helper's JSON keys */
export interface GoldItemView {
  id: string;
  agent: string;
  cycle: number;
  category?: string;
  subcategory?: string;
  query_kind?: string;
  expected_behavior: string;
  question: { en: string; de: string };
  answer?: { en?: string; de?: string };
  rationale?: string;
  sources?: string[];
  expected?: unknown;
  gold: GoldElementView[];
  problems: string[];
  writable: boolean;
  why_not?: string | null;
}
/* eslint-enable @typescript-eslint/naming-convention */

export interface GoldItemSummary {
  id: string;
  agent: string;
  behavior: string;
  kind?: string;
  category?: string;
  subcategory?: string;
  question: { en: string; de: string };
  elements: number;
  keys: number;
}

export interface GoldMemory {
  agent: string;
  view: GoldView;
  states: string[];
  wmes: Wme[];
  /** Semantic memory, as WMEs of nodes `smem:@N`. */
  ltis: Wme[];
  /** Identifier → the `smem:@N` node it is an instance of. */
  links: Record<string, string>;
  episodes: number;
  cycle: number;
}

export interface GoldTick {
  key: number;
  support: number;
  anchor: number;
  cycle: number;
  others: string[];
}

export interface GoldTimeline {
  episodes: number;
  cycle: number;
  /** By episode number as text, and `now`. An episode WME counts at the episode it names. */
  ticks: Record<string, GoldTick>;
  /** The stretches of episodes that the selected item's episode WMEs hold in (marked there too). */
  spans?: GoldSpan[];
}

export interface GoldSpan {
  first: number;
  last: number;
  kind: MarkKind;
}

/** Lanes for the spans of the episode bar: spans that overlap go side by side, at most `lanes`. */
export function spanLanes(
  spans: readonly GoldSpan[],
  lanes = 4
): { span: GoldSpan; lane: number }[] {
  const ends: number[] = [];
  return [...spans]
    .sort((a, b) => a.first - b.first || b.last - a.last)
    .map(span => {
      let lane = ends.findIndex(end => end < span.first);
      if (lane < 0) {
        lane = Math.min(ends.length, lanes - 1);
      }
      ends[lane] = Math.max(ends[lane] ?? 0, span.last);
      return { span, lane };
    });
}

const SMEM = 'smem:';

/** Whether an element shows in the graph of view (semantic memory in every view, if shown). */
export function showsIn(target: GoldTarget, view: GoldView, smem: boolean): boolean {
  switch (target.view) {
    case 'now':
      return view === 'now';
    case 'episode':
      return (
        typeof view === 'number' &&
        view >= (target.first ?? target.episode ?? view) &&
        view <= (target.last ?? target.first ?? target.episode ?? view)
      );
    case 'smem':
      return smem;
    default:
      return false;
  }
}

/** The marks of a gold trace on the graph of one view; a row with several elements gets the strongest. */
export function marksFor(
  gold: readonly GoldElementView[],
  view: GoldView,
  smem: boolean
): GraphMarks {
  const marks: GraphMarks = { rows: {}, nodes: {} };
  for (const g of gold) {
    if (!showsIn(g.target, view, smem)) {
      continue;
    }
    const mark = {
      kind: g.kind,
      title: `${g.kind === 'key' ? 'key element' : g.kind}: ${g.text}`,
      ...(g.fact ? { fact: g.fact } : {}),
      ...(g.kind !== 'anchor' ? { ref: g.identity } : {}),
    };
    if (g.target.row) {
      marks.rows[g.target.row] = mergeMarks(marks.rows[g.target.row], mark);
    } else if (g.target.node) {
      marks.nodes![g.target.node] = mergeMarks(marks.nodes![g.target.node], mark);
    }
  }
  return marks;
}

const RANK: Record<MarkKind, number> = { key: 0, support: 1, anchor: 2 };

/**
 * Where to look first when an item is opened: the strongest element of its trace in the graph of
 * view; if none shows there, the episode of its strongest episode WME. The row or node to focus,
 * if any.
 */
export function landingOf(
  gold: readonly GoldElementView[],
  view: GoldView,
  smem: boolean
): { view: GoldView; row?: string; node?: string } {
  const strongest = (elements: readonly GoldElementView[]) =>
    [...elements].sort((a, b) => RANK[a.kind] - RANK[b.kind])[0];
  const inGraph = (v: GoldView) =>
    gold.filter(g => (g.target.row || g.target.node) && showsIn(g.target, v, smem));
  let first = strongest(inGraph(view));
  if (!first) {
    const episode = strongest(gold.filter(g => g.target.view === 'episode'))?.target.episode;
    if (episode !== undefined) {
      view = episode;
      first = strongest(inGraph(view));
    }
  }
  return first ? { view, row: first.target.row, node: first.target.node } : { view };
}

/** The value of a WME as a gold element writes it: an acceptable preference as `O3 +`. */
function goldValue(w: Wme): string {
  return w.preference ? `${w.value} ${w.preference}` : w.value;
}

/** The row id of a WME (`wmeRowId`). */
export function rowOf(w: Wme): string {
  return `${w.id}::${w.attr}::${goldValue(w)}`;
}

/**
 * The gold element that a row of the view's graph stands for: a `wme` now, an `episode-wme` of
 * the episode, an `smem-wme` of semantic memory. Null for rows that are no WME (instance links).
 */
export function elementForRow(memory: GoldMemory, rowId: string): Record<string, unknown> | null {
  const lti = memory.ltis.find(w => rowOf(w) === rowId);
  if (lti) {
    const value = goldValue(lti);
    return {
      type: 'smem-wme',
      lti: lti.id.slice(SMEM.length),
      attr: lti.attr,
      value: value.startsWith(SMEM) ? value.slice(SMEM.length) : value,
    };
  }
  const w = memory.wmes.find(x => rowOf(x) === rowId);
  if (!w) {
    return null;
  }
  return memory.view === 'now'
    ? { type: 'wme', id: w.id, attr: w.attr, value: goldValue(w) }
    : { type: 'episode-wme', episode: memory.view, id: w.id, attr: w.attr, value: goldValue(w) };
}

/** The graph of a view: working memory or the episode, with semantic memory if smem. */
export function buildGoldGraph(memory: GoldMemory, smem: boolean): DatamapGraph {
  const ltiIds = smem ? [...new Set(memory.ltis.map(w => w.id))] : [];
  const kinds: Record<string, GraphNodeKind> = Object.fromEntries(ltiIds.map(id => [id, 'lti']));
  const wmes = smem ? [...memory.wmes, ...memory.ltis] : memory.wmes;
  // Memory is read whole: an identifier without contents is empty, not cut off.
  const revealed = new Set(wmes.filter(w => w.valtype === 'id').map(w => w.value));
  return buildWorkingMemoryGraph(
    { agent: memory.agent, states: memory.states, wmes },
    {
      revealed,
      kinds,
      extraSeeds: ltiIds,
      links: smem ? memory.links : undefined,
      titleOf: id => (id.startsWith(SMEM) ? `${id.slice(SMEM.length)} (smem)` : id),
    }
  );
}

/** The node a target row belongs to: the part of the row id before the first `::`. */
export function nodeOfRow(rowId: string): string {
  return rowId.split('::')[0];
}
