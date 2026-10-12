/**
 * Pure (no `vscode` import) conversion of a live working-memory snapshot into the
 * same node/edge graph model the visual data map uses, so the webview renders
 * both. One node per identifier, one row per WME.
 */

import {
  DatamapGraph,
  GraphEdge,
  GraphNode,
  GraphNodeKind,
  GraphRow,
} from '../datamap/datamapGraph.js';
import { Wme, WmeValueType, WorkingMemorySnapshot, wmeRowId } from './workingMemory.js';

const VALUE_TYPE: Record<WmeValueType, GraphRow['valueType']> = {
  id: 'SOAR_ID',
  int: 'INTEGER',
  float: 'FLOAT',
  string: 'STRING',
};

export interface WorkingMemoryGraphOptions {
  /** Identifiers the user already asked to reveal; they never offer the reveal button again. */
  revealed?: ReadonlySet<string>;
  /**
   * Row ids (`wmeRowId`) that are new / retracted since the previous stop. The snapshot must
   * already contain the retracted WMEs (see `diffWmes`). Omit to render without change marks.
   */
  diff?: { added: ReadonlySet<string>; removed: ReadonlySet<string> };
}

export function buildWorkingMemoryGraph(
  snapshot: WorkingMemorySnapshot,
  options: WorkingMemoryGraphOptions = {}
): DatamapGraph {
  const bySource = new Map<string, Wme[]>();
  const operatorIds = new Set<string>();
  for (const wme of snapshot.wmes) {
    const list = bySource.get(wme.id) ?? [];
    list.push(wme);
    bySource.set(wme.id, list);
    if (wme.valtype === 'id' && wme.attr === 'operator') {
      operatorIds.add(wme.value);
    }
  }

  const stateIndex = new Map(snapshot.states.map((id, i) => [id, i]));
  const seeds = snapshot.rootIds ?? snapshot.states;
  const rootId = seeds[0] ?? '';

  const nameOf = (id: string): string | undefined =>
    bySource.get(id)?.find(w => w.attr === 'name' && w.valtype !== 'id')?.value;

  const kindOf = (id: string): GraphNodeKind => {
    const stateRank = stateIndex.get(id);
    if (stateRank === 0) {
      return 'state';
    }
    if (stateRank !== undefined) {
      return 'substate';
    }
    // Named non-state identifiers are operators (covers `print <o>` views, where the
    // `^operator` WME that points at it is not part of the result).
    return operatorIds.has(id) || nameOf(id) !== undefined ? 'operator' : 'other';
  };

  // BFS from every goal-stack state; first inbound WME of an identifier is its owning (child) edge.
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const queue: string[] = [];
  const enqueue = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      queue.push(id);
    }
  };
  seeds.forEach(enqueue);

  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    const rows: GraphRow[] = [];
    const rowIds = new Set<string>();
    const wmes = [...(bySource.get(id) ?? [])].sort(
      (a, b) => a.attr.localeCompare(b.attr) || a.value.localeCompare(b.value)
    );
    for (const wme of wmes) {
      const rowId = wmeRowId(wme);
      if (rowIds.has(rowId)) {
        continue;
      }
      rowIds.add(rowId);
      const isId = wme.valtype === 'id';

      const change = options.diff?.removed.has(rowId)
        ? 'removed'
        : options.diff?.added.has(rowId)
          ? 'added'
          : undefined;
      // A retracted proposal is shown as retracted (red), not as an active proposal.
      const proposal = wme.preference === '+' && change !== 'removed';
      const row: GraphRow = {
        id: rowId,
        name: wme.attr,
        valueType: VALUE_TYPE[wme.valtype],
        toId: wme.value,
        valueLabel: isId ? (wme.preference ?? '') : wme.value,
      };
      if (change) {
        row.change = change;
      }
      if (proposal) {
        row.proposal = true;
      }
      if (isId) {
        const firstVisit = !seen.has(wme.value);
        row.targetId = wme.value;
        row.edgeKind = firstVisit ? 'child' : 'link';
        edges.push({
          id: rowId,
          source: id,
          target: wme.value,
          kind: row.edgeKind,
          ...(change ? { change } : {}),
          ...(proposal ? { proposal: true } : {}),
        });
        enqueue(wme.value);
      }
      rows.push(row);
    }

    const kind = kindOf(id);
    const name = nameOf(id);
    const node: GraphNode = {
      id,
      title: name ? `${id} · ${name}` : id,
      kind,
      rows,
      targets: [],
    };
    // Reachable only as a value, never printed from: its contents were cut off by the depth limit.
    if (rows.length > 0 && rows.every(r => r.change === 'removed')) {
      node.change = 'removed';
    } else if (rows.length > 0 && rows.every(r => r.change === 'added')) {
      node.change = 'added';
    }
    if (rows.length === 0 && !bySource.has(id) && !options.revealed?.has(id)) {
      node.canReveal = true;
    }
    nodes.push(node);
  }

  const graph: DatamapGraph = { rootId, nodes, edges, readOnly: true };
  if (options.diff) {
    graph.changes = { added: options.diff.added.size, removed: options.diff.removed.size };
  }
  return graph;
}
