/**
 * Row-aware vertical ordering for the left-to-right graph layout.
 *
 * dagre positions whole vertices and knows nothing about the attribute row an edge leaves
 * from (nor about link edges, which are kept out of its ranking). Children therefore end up
 * in an order unrelated to their parent's row order, so edges cross needlessly. This pass
 * keeps dagre's ranks (x) and re-orders each rank by the barycenter of where its incoming
 * edges actually start, row offset included, sweeping rank by rank from the left.
 */

export interface OrderNode {
  id: string;
  /** Rank position (center x); nodes with the same rounded x form a rank. */
  x: number;
  /** Top edge. */
  y: number;
  height: number;
}

export interface OrderEdge {
  source: string;
  target: string;
  /** Vertical offset of the source attribute row's center from the top of the source node. */
  sourceOffset: number;
}

/** Returns the new top `y` per node id. */
export function orderRanksByRows(
  nodes: readonly OrderNode[],
  edges: readonly OrderEdge[],
  gap: number
): Map<string, number> {
  const top = new Map(nodes.map(n => [n.id, n.y]));
  const byId = new Map(nodes.map(n => [n.id, n]));
  const incoming = new Map<string, OrderEdge[]>();
  for (const e of edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    // Only edges pointing rightwards are anchors; back-references and self-loops are ignored.
    if (s && t && Math.round(s.x) < Math.round(t.x)) {
      const list = incoming.get(e.target) ?? [];
      list.push(e);
      incoming.set(e.target, list);
    }
  }

  const ranks = new Map<number, OrderNode[]>();
  for (const n of nodes) {
    const key = Math.round(n.x);
    const list = ranks.get(key) ?? [];
    list.push(n);
    ranks.set(key, list);
  }

  for (const key of [...ranks.keys()].sort((a, b) => a - b)) {
    const rank = ranks.get(key)!;
    // Desired center per node: mean start of its incoming edges, else where dagre put it.
    const desired = new Map<string, number>();
    for (const n of rank) {
      const ins = incoming.get(n.id);
      desired.set(
        n.id,
        ins && ins.length > 0
          ? ins.reduce((sum, e) => sum + top.get(e.source)! + e.sourceOffset, 0) / ins.length
          : n.y + n.height / 2
      );
    }
    const sorted = [...rank].sort(
      (a, b) => desired.get(a.id)! - desired.get(b.id)! || a.y - b.y || a.id.localeCompare(b.id)
    );

    const placed: number[] = [];
    let bottom = -Infinity;
    for (const n of sorted) {
      const wanted = desired.get(n.id)! - n.height / 2;
      const y = Math.max(wanted, bottom + gap);
      placed.push(y);
      bottom = y + n.height;
    }
    // Packing pushes nodes down; shift the whole rank back by the mean residual.
    const shift =
      sorted.reduce((sum, n, i) => sum + (desired.get(n.id)! - n.height / 2 - placed[i]), 0) /
      sorted.length;
    sorted.forEach((n, i) => top.set(n.id, placed[i] + shift));
  }
  return top;
}
