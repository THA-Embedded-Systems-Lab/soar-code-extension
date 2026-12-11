/**
 * Pure (no React, no `vscode`) marks that an overlay puts on graph rows and nodes, such as
 * the elements of a gold trace, and the "trace only" view of a graph that keeps only what
 * is marked.
 */

import type { DatamapGraph } from '../datamap/datamapGraph.js';

/** `key` and `support` are annotated elements; an `anchor` only joins them to a state. */
export type MarkKind = 'key' | 'support' | 'anchor';

export interface RowMark {
  kind: MarkKind;
  /** Elements that are forms of one fact share its name; hovering one highlights all. */
  fact?: string;
  /** Hover text: what the mark stands for. */
  title?: string;
  /** The overlay's own reference of the marked element (e.g. its identity), for actions. */
  ref?: string;
}

export interface GraphMarks {
  /** By row id (`GraphRow.id`, which is also the id of the row's edge). */
  rows: Record<string, RowMark>;
  /** Nodes marked as a whole, by node id. */
  nodes?: Record<string, RowMark>;
}

/** A button an overlay offers on a row; the canvas reports a click with its `id`. */
export interface RowAction {
  id: string;
  label: string;
  title: string;
}

/** Ask the canvas to show a node (and select one of its rows); a new `seq` asks again. */
export interface GraphFocus {
  nodeId: string;
  rowId?: string;
  seq: number;
}

const STRENGTH: Record<MarkKind, number> = { key: 3, support: 2, anchor: 1 };

/** The stronger of two marks on one row (key over support over anchor), titles joined. */
export function mergeMarks(a: RowMark | undefined, b: RowMark): RowMark {
  if (!a) {
    return b;
  }
  const [strong, weak] = STRENGTH[b.kind] > STRENGTH[a.kind] ? [b, a] : [a, b];
  const title = [strong.title, weak.title].filter(Boolean).join('\n');
  return {
    ...weak,
    ...strong,
    fact: strong.fact ?? weak.fact,
    ref: strong.ref ?? weak.ref,
    ...(title ? { title } : {}),
  };
}

/**
 * The graph with only what is marked: marked rows, nodes with a marked row or a mark of their
 * own, and the targets of marked rows (shown without rows), with the edges between them.
 */
export function traceGraph(graph: DatamapGraph, marks: GraphMarks): DatamapGraph {
  const markedRow = (id: string) => marks.rows[id] !== undefined;
  const targets = new Set(graph.edges.filter(e => markedRow(e.id)).map(e => e.target));
  const nodes = graph.nodes
    .map(n => ({ ...n, rows: n.rows.filter(r => markedRow(r.id)) }))
    .filter(n => n.rows.length > 0 || targets.has(n.id) || marks.nodes?.[n.id] !== undefined);
  const kept = new Set(nodes.map(n => n.id));
  const edges = graph.edges.filter(
    e => markedRow(e.id) && kept.has(e.source) && kept.has(e.target)
  );
  return { ...graph, nodes, edges };
}
