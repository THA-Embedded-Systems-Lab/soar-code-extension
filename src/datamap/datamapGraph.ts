/**
 * Pure (no `vscode` import) conversion of a project's datamap into a node/edge
 * graph for the visual data map webview.
 *
 * Only SOAR_ID vertices become nodes. Every outgoing datamap edge (attribute) of
 * a vertex becomes a `GraphRow` of that node, so each attribute is an
 * individually addressable element: identifier-valued rows own a graph edge,
 * leaf rows (enumeration/integer/float/string/foreign) carry their value label.
 */

import * as path from 'path';
import { DMVertex, LayoutNode, ProjectContext, hasChildren } from '../server/visualSoarProject.js';
import { buildLayoutPathIndex } from '../layout/layoutPaths.js';

export type GraphNodeKind = 'state' | 'operator' | 'high-level-operator' | 'substate' | 'other';

export type GraphEdgeKind = 'child' | 'link' | 'substate';

export interface GraphRow {
  /**
   * Stable across reloads: `<vertexId>::<attribute>::<targetId>`. Also the id of
   * the row's graph edge (when it has one), so overlays (rule usage, live working
   * memory, edits) can key on it.
   */
  id: string;
  /** Attribute name, without the `^`. */
  name: string;
  valueType: DMVertex['type'];
  /** The datamap edge's comment, if any. */
  comment?: string;
  /** Datamap vertex the attribute's edge points at (may not exist when dangling). */
  toId: string;
  /** True for rows the datamap itself does not contain (HLO → substate); not editable. */
  synthetic?: boolean;
  /** Full list of choices for enumeration attributes (`valueLabel` is truncated). */
  choices?: string[];
  /** Display text for the value: enumeration choices, range, or a note. Empty for identifiers. */
  valueLabel: string;
  /** Target SOAR_ID vertex, when this attribute points at an identifier. */
  targetId?: string;
  /** Kind of the row's graph edge; set exactly when `targetId` is. */
  edgeKind?: GraphEdgeKind;
  /** Live working memory: how the WME changed since the previous stop. */
  change?: WmChange;
  /** Live working memory: identifier value with unknown contents; the row offers "reveal" for it. */
  revealId?: string;
  /** Live working memory: acceptable-preference WME, i.e. a proposed operator. */
  proposal?: boolean;
}

/** Live working memory change marker (`added` = new since the previous stop, `removed` = retracted). */
export type WmChange = 'added' | 'removed';

/** Something the user can jump to from a vertex: a source file or a folder. */
export interface GraphTarget {
  label: string;
  /** Absolute path. Resolved host-side by (nodeId, index); the webview never sends paths back. */
  path: string;
  kind: 'file' | 'folder';
}

export interface GraphNode {
  id: string;
  /** Header text shown at the top of the node. */
  title: string;
  kind: GraphNodeKind;
  /** Comment of the owning (first inbound) edge, if any. */
  comment?: string;
  rows: GraphRow[];
  /** Live working memory: identifier whose contents were not fetched (depth limit); the webview offers "reveal". */
  canReveal?: boolean;
  /** Live working memory: every WME of this identifier is new / retracted. */
  change?: WmChange;
  /** Files/folders associated with this vertex through the layout tree (operators, substates). */
  targets: GraphTarget[];
}

export interface GraphEdge {
  /** Equals the `id` of the originating `GraphRow`. */
  id: string;
  source: string;
  target: string;
  /**
   * `child`: first (owning) edge into the target. `link`: a further edge into an
   * already-visited vertex (shared/linked attribute or cycle). `substate`:
   * high-level operator → its disconnected substate datamap root.
   */
  kind: GraphEdgeKind;
  change?: WmChange;
  proposal?: boolean;
}

export interface DatamapGraph {
  rootId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Set for non-editable graphs (live working memory): the webview hides edit controls. */
  readOnly?: boolean;
  /** Live working memory with change tracking on: counts shown in the toolbar. */
  changes?: { added: number; removed: number };
}

const MAX_ENUM_PREVIEW = 4;

function describeLeaf(vertex: DMVertex): string {
  switch (vertex.type) {
    case 'ENUMERATION': {
      const shown = vertex.choices.slice(0, MAX_ENUM_PREVIEW).join(', ');
      const more = vertex.choices.length > MAX_ENUM_PREVIEW ? ', …' : '';
      return `{${shown}${more}}`;
    }
    case 'INTEGER':
    case 'FLOAT': {
      const min = vertex.min ?? '-∞';
      const max = vertex.max ?? '∞';
      return `${vertex.type === 'INTEGER' ? 'int' : 'float'} [${min}..${max}]`;
    }
    case 'STRING':
      return 'string';
    case 'FOREIGN':
      return `foreign (${vertex.foreignDMPath})`;
    default:
      return '';
  }
}

/** Single enumeration name of an operator vertex (`^name`), if any. */
function getOperatorName(vertex: DMVertex, index: Map<string, DMVertex>): string | undefined {
  if (vertex.type !== 'SOAR_ID') {
    return undefined;
  }
  const nameEdge = vertex.outEdges?.find(e => e.name === 'name');
  const nameVertex = nameEdge ? index.get(nameEdge.toId) : undefined;
  if (nameVertex?.type === 'ENUMERATION' && nameVertex.choices.length > 0) {
    return nameVertex.choices[0];
  }
  return undefined;
}

/**
 * Map of lower-cased high-level operator name → substate datamap root id, taken
 * from layout nodes (same association the datamap tree provider uses).
 */
function buildHighLevelSubstateMap(context: ProjectContext): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of context.layoutIndex.values()) {
    if (
      (node.type === 'HIGH_LEVEL_OPERATOR' || node.type === 'HIGH_LEVEL_FILE_OPERATOR') &&
      node.dmId &&
      node.name
    ) {
      map.set(node.name.toLowerCase(), node.dmId);
    }
  }
  return map;
}

const OPERATOR_LAYOUT_TYPES = new Set([
  'OPERATOR',
  'HIGH_LEVEL_OPERATOR',
  'HIGH_LEVEL_FILE_OPERATOR',
  'FILE_OPERATOR',
]);

/** Layout operator nodes named `name` that live directly in `container` (looking through plain folders). */
function operatorsIn(container: LayoutNode, name: string): LayoutNode[] {
  const found: LayoutNode[] = [];
  const visit = (node: LayoutNode): void => {
    if (!hasChildren(node) || !node.children) {
      return;
    }
    for (const child of node.children) {
      if (OPERATOR_LAYOUT_TYPES.has(child.type)) {
        if ('name' in child && child.name.toLowerCase() === name.toLowerCase()) {
          found.push(child);
        }
      } else if (child.type === 'FOLDER') {
        visit(child);
      }
    }
  };
  visit(container);
  return found;
}

export function buildDatamapGraph(context: ProjectContext): DatamapGraph {
  const index = context.datamapIndex;
  const rootId = context.project.datamap.rootId;
  const highLevel = buildHighLevelSubstateMap(context);
  const layoutPaths = buildLayoutPathIndex(context.project);
  const projectDir = path.dirname(context.projectFile);
  const abs = (rel: string) => path.join(projectDir, rel);
  const layoutByDmId = new Map<string, LayoutNode>();
  for (const layoutNode of context.layoutIndex.values()) {
    if ('dmId' in layoutNode && layoutNode.dmId && layoutNode.type.startsWith('HIGH_LEVEL')) {
      layoutByDmId.set(layoutNode.dmId, layoutNode);
    }
  }

  const targetsFor = (layoutNodes: LayoutNode[]): GraphTarget[] =>
    layoutNodes.flatMap(layoutNode => {
      const entry = layoutPaths.get(layoutNode.id);
      const targets: GraphTarget[] = [];
      if (entry?.file) {
        targets.push({ label: `Go to ${entry.file}`, path: abs(entry.file), kind: 'file' });
      }
      if (entry?.folder) {
        targets.push({
          label: `Reveal folder ${entry.folder}`,
          path: abs(entry.folder),
          kind: 'folder',
        });
      }
      return targets;
    });

  /** The layout operator nodes an operator vertex under `stateVertexId` stands for. */
  const operatorLayoutNodes = (stateVertexId: string, name: string): LayoutNode[] => {
    const container =
      stateVertexId === rootId ? context.project.layout : layoutByDmId.get(stateVertexId);
    const scoped = container ? operatorsIn(container, name) : [];
    if (scoped.length > 0) {
      return scoped;
    }
    // Fall back to a project-wide name match (same heuristic as the datamap tree).
    return [...context.layoutIndex.values()].filter(
      n =>
        OPERATOR_LAYOUT_TYPES.has(n.type) &&
        'name' in n &&
        n.name.toLowerCase() === name.toLowerCase()
    );
  };

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeById = new Map<string, GraphNode>();
  const queue: GraphNode[] = [];

  const addNode = (vertexId: string, title: string, kind: GraphNodeKind): GraphNode => {
    const node: GraphNode = { id: vertexId, title, kind, rows: [], targets: [] };
    nodes.push(node);
    nodeById.set(vertexId, node);
    queue.push(node);
    return node;
  };
  const addIdRow = (
    source: GraphNode,
    name: string,
    targetId: string,
    edgeKind: GraphEdgeKind,
    comment?: string,
    synthetic = false
  ): void => {
    const id = `${source.id}::${name}::${targetId}`;
    source.rows.push({
      id,
      name,
      valueType: 'SOAR_ID',
      toId: targetId,
      valueLabel: '',
      targetId,
      edgeKind,
      comment: comment || undefined,
      synthetic: synthetic || undefined,
    });
    edges.push({ id, source: source.id, target: targetId, kind: edgeKind });
  };

  if (index.get(rootId)?.type === 'SOAR_ID') {
    addNode(rootId, 'state (root)', 'state').targets = targetsFor([context.project.layout]);
  }

  let head = 0;
  const visitQueued = (): void => {
    for (; head < queue.length; head++) {
      const node = queue[head];
      const vertex = index.get(node.id);
      if (!vertex || vertex.type !== 'SOAR_ID') {
        continue;
      }

      for (const edge of vertex.outEdges ?? []) {
        const target = index.get(edge.toId);
        if (!target) {
          // Dangling edge (also reported by the integrity check): show it, flagged.
          node.rows.push({
            id: `${node.id}::${edge.name}::${edge.toId}`,
            name: edge.name,
            valueType: 'SOAR_ID',
            toId: edge.toId,
            valueLabel: '⚠ missing target',
            comment: edge.comment || undefined,
          });
          continue;
        }
        if (target.type !== 'SOAR_ID') {
          node.rows.push({
            id: `${node.id}::${edge.name}::${target.id}`,
            name: edge.name,
            valueType: target.type,
            toId: target.id,
            valueLabel: describeLeaf(target),
            choices: target.type === 'ENUMERATION' ? target.choices : undefined,
            comment: edge.comment || undefined,
          });
          continue;
        }
        if (nodeById.has(target.id)) {
          addIdRow(node, edge.name, target.id, 'link', edge.comment);
          continue;
        }

        if (edge.name === 'operator') {
          const name = getOperatorName(target, index);
          const substateId = name ? highLevel.get(name.toLowerCase()) : undefined;
          const isHighLevel = substateId !== undefined && index.get(substateId)?.type === 'SOAR_ID';
          const opNode = addNode(
            target.id,
            name ? `operator: ${name}` : 'operator',
            isHighLevel ? 'high-level-operator' : 'operator'
          );
          opNode.comment = edge.comment || undefined;
          if (name) {
            opNode.targets = targetsFor(operatorLayoutNodes(node.id, name));
          }
          addIdRow(node, edge.name, target.id, 'child', edge.comment);
          if (isHighLevel) {
            // Synthetic attribute: the substate datamap is not an edge in the datamap itself.
            if (!nodeById.has(substateId)) {
              const substateLayout = layoutByDmId.get(substateId);
              addNode(substateId, `${name} (substate)`, 'substate').targets = targetsFor(
                substateLayout ? [substateLayout] : []
              );
            }
            addIdRow(opNode, 'substate', substateId, 'substate', undefined, true);
          }
        } else {
          addNode(target.id, `^${edge.name}`, 'other').comment = edge.comment || undefined;
          addIdRow(node, edge.name, target.id, 'child', edge.comment);
        }
      }
    }
  };
  visitQueued();

  // Substates no named operator leads to (impasse substates, mostly) are separate datamaps:
  // add them as further roots. Parents come first in the layout index, so a nested substate is
  // still reached through its own operator when there is one.
  for (const [substateId, layoutNode] of layoutByDmId) {
    if (!nodeById.has(substateId) && index.get(substateId)?.type === 'SOAR_ID') {
      addNode(substateId, `${layoutNode.name} (substate)`, 'substate').targets = targetsFor([
        layoutNode,
      ]);
      visitQueued();
    }
  }

  return { rootId, nodes, edges };
}
