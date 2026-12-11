/**
 * The graph canvas (React Flow) of the visual data map, the working-memory views and the
 * gold trace viewer. Each entry (`datamapGraphWebview.tsx`, `goldTraceWebview.tsx`) renders
 * it; esbuild bundles it into each entry's dist/*.{js,css}.
 *
 * Every datamap attribute is its own interactive row inside its vertex node;
 * identifier-valued rows own a graph edge anchored at that row.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  ControlButton,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { Graph, layout } from '@dagrejs/dagre';
import Fuse from 'fuse.js';
import '@xyflow/react/dist/style.css';
import './datamapGraphWebview.css';
import type {
  DatamapGraph,
  GraphEdgeKind,
  GraphNode,
  GraphNodeKind,
  GraphRow,
} from '../datamap/datamapGraph.js';
import type { GraphUsage, RowUsageStatus } from '../datamap/datamapGraphUsage.js';
import type { AttributeReference } from '../datamap/datamapUsage.js';
import { orderRanksByRows } from './rowOrdering.js';
import { post } from './vscodeApi.js';
import {
  traceGraph,
  type GraphFocus,
  type GraphMarks,
  type RowAction,
  type RowMark,
} from './graphMarks.js';

export type { GraphFocus, GraphMarks, RowAction, RowMark } from './graphMarks.js';

const HEADER_HEIGHT = 30;
const ROW_HEIGHT = 22;
const ROWS_PADDING = 6;
const CHAR_WIDTH = 7.4;

// Concrete color: SVG marker fills can't use CSS variables.
const SELECTED_EDGE_COLOR = '#3794ff';
const WM_ADDED_COLOR = '#22c55e';
const WM_REMOVED_COLOR = '#ef4444';
const WM_PROPOSAL_COLOR = '#f97316';
const MARK_COLORS = { key: '#e0a800', support: '#0ea5e9', anchor: '#9ca3af' } as const;
const INSTANCE_COLOR = '#14b8a6';

const KIND_LABELS: [GraphNodeKind, string][] = [
  ['state', 'State'],
  ['operator', 'Operator'],
  ['high-level-operator', 'High-level operator'],
  ['substate', 'Substate'],
  ['lti', 'Long-term identifier'],
];

const STATUS_LABELS: Record<RowUsageStatus, string> = {
  ok: 'tested and created by rules',
  'tested-not-created': 'tested by rules but never created (conditions can never match)',
  'created-not-tested': 'created by rules but never tested (possibly dead working memory)',
  unused: 'never tested or created by any rule',
  architectural: 'architectural attribute (provided by Soar)',
};

/** Names a single rule tests / creates, for the "highlight rule" mode. */
interface RuleFocus {
  uri: string;
  production: string;
  tested: Set<string>;
  created: Set<string>;
}

/** One search hit: a vertex (title match) or one of its attribute rows. */
interface SearchMatch {
  nodeId: string;
  rowId?: string;
}

interface SearchUi {
  active: boolean;
  /** Rows / vertex titles / vertices containing at least one match. */
  rowIds: ReadonlySet<string>;
  titleIds: ReadonlySet<string>;
  nodeIds: ReadonlySet<string>;
  current: SearchMatch | null;
}

interface RowUi {
  onOpenFileMenu: (nodeId: string, anchor: DOMRect) => void;
  search: SearchUi;
  selectedRowId: string | null;
  collapsedRowIds: ReadonlySet<string>;
  usage: GraphUsage | null;
  rule: RuleFocus | null;
  onSelectRow: (row: GraphRow) => void;
  onToggleRow: (row: GraphRow) => void;
  /** Live working memory: no editing controls. */
  readOnly: boolean;
  marks: GraphMarks | null;
  /** Hovering a form of a fact highlights all its forms (a style rule, no re-layout). */
  onHoverFact: (fact: string | null) => void;
  rowActions?: (row: GraphRow, mark: RowMark | undefined) => RowAction[];
  onRowAction?: (action: string, row: GraphRow) => void;
}

interface VertexData extends Record<string, unknown> {
  node: GraphNode;
  ui: RowUi;
}
type VertexFlowNode = Node<VertexData, 'vertex'>;

function nodeSize(node: GraphNode): { width: number; height: number } {
  const textWidth = Math.max(
    node.title.length + 2,
    ...node.rows.map(r => r.name.length + 1 + r.valueLabel.length + 14)
  );
  return {
    width: Math.min(Math.max(textWidth * CHAR_WIDTH + 36, 170), 520),
    height: HEADER_HEIGHT + ROWS_PADDING + (node.rows.length + 1) * ROW_HEIGHT,
  };
}

/** Hover hint: the datamap comment first (that is what you are after), then the attribute facts. */
function rowTooltip(row: GraphRow): string {
  const facts = row.targetId
    ? `^${row.name} → identifier (${row.edgeKind})`
    : `^${row.name} ${row.valueLabel}`.trim();
  return row.comment ? `${row.comment}\n\n${facts}` : facts;
}

function ruleClass(row: GraphRow, rule: RuleFocus | null): string {
  if (!rule) {
    return '';
  }
  const tests = rule.tested.has(row.name);
  const creates = rule.created.has(row.name);
  return tests && creates
    ? ' rule-both'
    : tests
      ? ' rule-tests'
      : creates
        ? ' rule-creates'
        : ' rule-dim';
}

function searchClass(row: GraphRow, search: SearchUi): string {
  if (!search.active || !search.rowIds.has(row.id)) {
    return '';
  }
  return search.current?.rowId === row.id ? ' search-match search-current' : ' search-match';
}

function AttrRow({ vertexId, row, ui }: { vertexId: string; row: GraphRow; ui: RowUi }) {
  const foldable = row.edgeKind === 'child' || row.edgeKind === 'substate';
  const dangling = row.valueType === 'SOAR_ID' && !row.targetId;
  const asLink = row.edgeKind === 'link' || dangling;
  const editable = !ui.readOnly && !row.synthetic && !asLink;
  const status = ui.usage?.status[row.id];
  const refs = ui.usage?.byName[row.name];
  const usageClass = status ? ` usage-${status}` : '';
  const mark = ui.marks?.rows[row.id];
  const markClass = mark ? ` mark-${mark.kind}` : '';
  const actions = ui.rowActions?.(row, mark) ?? [];
  const instance = row.edgeKind === 'instance';
  return (
    <div
      className={`attr-row nodrag${row.id === ui.selectedRowId ? ' selected' : ''}${usageClass}${row.change ? ` wm-${row.change}` : ''}${row.proposal ? ' wm-proposal' : ''}${ruleClass(row, ui.rule)}${searchClass(row, ui.search)}${markClass}${instance ? ' instance-row' : ''}`}
      title={mark?.title ? `${mark.title}\n\n${rowTooltip(row)}` : rowTooltip(row)}
      data-fact={mark?.fact}
      onClick={() => ui.onSelectRow(row)}
      onMouseEnter={mark?.fact ? () => ui.onHoverFact(mark.fact!) : undefined}
      onMouseLeave={mark?.fact ? () => ui.onHoverFact(null) : undefined}
    >
      <span className="attr-name">{instance ? row.name : `^${row.name}`}</span>
      {refs && status !== 'architectural' && (
        <span className="attr-badges">
          {refs.tested.length > 0 && <span className="badge-t">T{refs.tested.length}</span>}
          {refs.created.length > 0 && <span className="badge-c">C{refs.created.length}</span>}
        </span>
      )}
      {row.valueLabel && (
        <span className={`attr-value${row.valueLabel.startsWith('⚠') ? ' warn' : ''}`}>
          {row.valueLabel}
        </span>
      )}
      {row.revealId && (
        <button
          className="attr-reveal nodrag"
          title={`Reveal ${row.revealId} (print its contents)`}
          onClick={e => {
            e.stopPropagation();
            post({ type: 'revealNode', nodeId: row.revealId });
          }}
        >
          ⤵
        </button>
      )}
      <span className="attr-actions">
        {actions.map(action => (
          <button
            key={action.id}
            title={action.title}
            onClick={e => {
              e.stopPropagation();
              ui.onRowAction?.(action.id, row);
            }}
          >
            {action.label}
          </button>
        ))}
        {editable && (
          <button
            title="Edit attribute"
            onClick={e => {
              e.stopPropagation();
              post({ type: 'editAttribute', toId: row.toId, name: row.name });
            }}
          >
            ✎
          </button>
        )}
        {!ui.readOnly && !row.synthetic && (
          <button
            title={asLink ? 'Remove link' : 'Delete attribute'}
            onClick={e => {
              e.stopPropagation();
              post({
                type: 'deleteAttribute',
                parentId: vertexId,
                name: row.name,
                toId: row.toId,
                asLink,
              });
            }}
          >
            ✕
          </button>
        )}
      </span>
      {foldable && (
        <button
          className="attr-toggle"
          title={ui.collapsedRowIds.has(row.id) ? 'Expand' : 'Collapse'}
          onClick={e => {
            e.stopPropagation();
            ui.onToggleRow(row);
          }}
        >
          {ui.collapsedRowIds.has(row.id) ? '▸' : '▾'}
        </button>
      )}
      {row.targetId && (
        <Handle type="source" position={Position.Right} id={row.id} isConnectable={false} />
      )}
    </div>
  );
}

function VertexNodeView({ data }: NodeProps<VertexFlowNode>) {
  const { node, ui } = data;
  return (
    <div
      className={`vertex-node kind-${node.kind}${node.change ? ` wm-node-${node.change}` : ''}${ui.search.active && !ui.search.nodeIds.has(node.id) ? ' search-dim' : ''}${ui.marks?.nodes?.[node.id] ? ` node-mark-${ui.marks.nodes[node.id].kind}` : ''}`}
      title={ui.marks?.nodes?.[node.id]?.title}
    >
      <div
        title={node.comment}
        className={`vertex-header${ui.search.titleIds.has(node.id) ? ' search-match' : ''}${ui.search.current?.nodeId === node.id && !ui.search.current.rowId ? ' search-current' : ''}`}
      >
        <Handle type="target" position={Position.Left} id="in" isConnectable={false} />
        {node.title}
        {node.canReveal && (
          <button
            className="node-file-btn node-reveal-btn nodrag"
            title="Reveal contents (print this identifier)"
            onClick={e => {
              e.stopPropagation();
              post({ type: 'revealNode', nodeId: node.id });
            }}
          >
            ⤵
          </button>
        )}
        {node.targets.length > 0 && (
          <button
            className="node-file-btn nodrag"
            title={node.targets.length === 1 ? node.targets[0].label : 'Go to file…'}
            onClick={e => {
              e.stopPropagation();
              ui.onOpenFileMenu(node.id, e.currentTarget.getBoundingClientRect());
            }}
          >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
              <path
                fill="currentColor"
                d="M3 1.5A1.5 1.5 0 0 1 4.5 0h4.88a1.5 1.5 0 0 1 1.06.44l2.12 2.12c.28.28.44.66.44 1.06V14.5A1.5 1.5 0 0 1 11.5 16h-7A1.5 1.5 0 0 1 3 14.5v-13zM4.5 1a.5.5 0 0 0-.5.5v13a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V4H9.5A1.5 1.5 0 0 1 8 2.5V1H4.5zM9 1.2V2.5a.5.5 0 0 0 .5.5h1.3L9 1.2z"
              />
            </svg>
          </button>
        )}
      </div>
      <div className="vertex-rows">
        {node.rows.map(row => (
          <AttrRow key={row.id} vertexId={node.id} row={row} ui={ui} />
        ))}
        {!ui.readOnly && (
          <div className="add-row nodrag">
            <button
              title="Add a new attribute to this vertex"
              onClick={() => post({ type: 'addAttribute', vertexId: node.id })}
            >
              + attribute
            </button>
            <button
              title="Add an attribute that links to an existing vertex"
              onClick={() => post({ type: 'addLinkedAttribute', vertexId: node.id })}
            >
              + link
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const nodeTypes = { vertex: VertexNodeView };

/** Owning edges (`child`, `substate`): collapsing one hides what it leads to. */
function isOwningEdge(edge: { kind: GraphEdgeKind }): boolean {
  return edge.kind === 'child' || edge.kind === 'substate';
}

/** Ids of nodes hidden because an ancestor row (an owning edge) is collapsed. */
function computeHidden(graph: DatamapGraph, collapsedRowIds: ReadonlySet<string>): Set<string> {
  const owned = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (isOwningEdge(e)) {
      owned.set(e.source, [...(owned.get(e.source) ?? []), e.target]);
    }
  }
  const hidden = new Set<string>();
  const stack: string[] = [];
  for (const e of graph.edges) {
    if (isOwningEdge(e) && collapsedRowIds.has(e.id)) {
      stack.push(e.target);
    }
  }
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (hidden.has(id)) {
      continue;
    }
    hidden.add(id);
    stack.push(...(owned.get(id) ?? []));
  }
  return hidden;
}

function findRow(graph: DatamapGraph, rowId: string): { node: GraphNode; row: GraphRow } | null {
  for (const node of graph.nodes) {
    const row = node.rows.find(r => r.id === rowId);
    if (row) {
      return { node, row };
    }
  }
  return null;
}

function RefList({
  title,
  refs,
  onOpen,
}: {
  title: string;
  refs: AttributeReference[];
  onOpen: (ref: AttributeReference) => void;
}) {
  return (
    <div className="ref-group">
      <div className="ref-title">
        {title} ({refs.length})
      </div>
      <div className="ref-list">
        {refs.map(ref => (
          <button
            key={`${ref.uri}:${ref.production}`}
            className="ref"
            title={`${ref.uri}:${ref.line + 1}`}
            onClick={() => onOpen(ref)}
          >
            {ref.production}
            <span className="ref-file">{ref.uri.split(/[\\/]/).pop()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DetailPanel({
  graph,
  rowId,
  usage,
  onOpen,
}: {
  graph: DatamapGraph;
  rowId: string | null;
  usage: GraphUsage | null;
  onOpen: (ref: AttributeReference) => void;
}) {
  const found = rowId ? findRow(graph, rowId) : null;
  if (!found) {
    return <div className="detail">Click an attribute to inspect it.</div>;
  }
  const { node, row } = found;
  const value = row.targetId
    ? `→ ${graph.nodes.find(n => n.id === row.targetId)?.title ?? row.targetId} (${row.edgeKind})`
    : row.valueLabel;
  const status = usage?.status[row.id];
  const refs = usage?.byName[row.name];
  return (
    <div className="detail">
      <div>
        <strong>{node.title}</strong> ^{row.name} {value}
      </div>
      {row.comment && <div className="comment">{row.comment}</div>}
      {status && <div className={`status status-${status}`}>{STATUS_LABELS[status]}</div>}
      {refs && (refs.tested.length > 0 || refs.created.length > 0) && (
        <div className="ref-groups">
          {refs.tested.length > 0 && (
            <RefList title="Tested by" refs={refs.tested} onOpen={onOpen} />
          )}
          {refs.created.length > 0 && (
            <RefList title="Created by" refs={refs.created} onOpen={onOpen} />
          )}
        </div>
      )}
      {refs && <div className="hint">Usage is matched by attribute name.</div>}
    </div>
  );
}

/** Every production referenced by the usage data, with the names it tests/creates. */
function collectRules(usage: GraphUsage | null): RuleFocus[] {
  const rules = new Map<string, RuleFocus>();
  if (!usage) {
    return [];
  }
  for (const [name, refs] of Object.entries(usage.byName)) {
    for (const [side, list] of [
      ['tested', refs.tested],
      ['created', refs.created],
    ] as const) {
      for (const ref of list) {
        const key = `${ref.uri}\0${ref.production}`;
        let rule = rules.get(key);
        if (!rule) {
          rule = {
            uri: ref.uri,
            production: ref.production,
            tested: new Set(),
            created: new Set(),
          };
          rules.set(key, rule);
        }
        rule[side].add(name);
      }
    }
  }
  return [...rules.values()].sort((a, b) => a.production.localeCompare(b.production));
}

type ResultType =
  | 'State'
  | 'Operator'
  | 'High-level operator'
  | 'Substate'
  | 'Structure'
  | 'Attribute'
  | 'Value'
  | 'Rule';

const RESULT_ORDER: ResultType[] = [
  'High-level operator',
  'Operator',
  'State',
  'Substate',
  'Structure',
  'Attribute',
  'Value',
  'Rule',
];

/** Filter chips under the search box; none active = show everything. */
const SEARCH_FILTERS: { id: string; label: string; types: ResultType[] }[] = [
  { id: 'operators', label: 'Operators', types: ['Operator', 'High-level operator'] },
  { id: 'states', label: 'States', types: ['State', 'Substate'] },
  { id: 'structures', label: 'Structures', types: ['Structure'] },
  { id: 'attributes', label: 'Attributes', types: ['Attribute'] },
  { id: 'values', label: 'Values', types: ['Value'] },
  { id: 'rules', label: 'Rules', types: ['Rule'] },
];

const NODE_RESULT_TYPE: Record<GraphNodeKind, ResultType> = {
  state: 'State',
  operator: 'Operator',
  'high-level-operator': 'High-level operator',
  substate: 'Substate',
  lti: 'Structure',
  other: 'Structure',
};

interface SearchResult {
  key: string;
  type: ResultType;
  primary: string;
  secondary: string;
  /** Short value-type tag for attribute/value results (enum, int, identifier, …). */
  badge?: string;
  /** Vertex kind, to color vertex results like their nodes. */
  kind?: GraphNodeKind;
  nodeId?: string;
  rowId?: string;
  rule?: RuleFocus;
  score: number;
  /** True when the text only matches approximately (not as a substring). */
  fuzzy: boolean;
}

function valueBadge(row: GraphRow): string {
  if (row.valueType === 'SOAR_ID') {
    return row.targetId
      ? row.edgeKind === 'child'
        ? 'identifier'
        : (row.edgeKind ?? '')
      : 'missing';
  }
  return (
    { ENUMERATION: 'enum', INTEGER: 'int', FLOAT: 'float', STRING: 'string', FOREIGN: 'foreign' }[
      row.valueType
    ] ?? ''
  );
}

function fileName(uri: string): string {
  return uri.split(/[\\/]/).pop() ?? uri;
}

type SearchEntry = { text: string; result: Omit<SearchResult, 'score' | 'fuzzy'> };

/** Fuzzy index over vertex titles, attribute names, attribute values and rule names. */
function buildSearchIndex(graph: DatamapGraph, rules: RuleFocus[]): Fuse<SearchEntry> {
  const entries: SearchEntry[] = [];
  for (const node of graph.nodes) {
    entries.push({
      text: node.title,
      result: {
        key: `node:${node.id}`,
        type: NODE_RESULT_TYPE[node.kind],
        primary: node.title,
        secondary: `${node.rows.length} attribute${node.rows.length === 1 ? '' : 's'}`,
        kind: node.kind,
        nodeId: node.id,
      },
    });
    for (const row of node.rows) {
      entries.push({
        text: row.name,
        result: {
          key: `row:${row.id}`,
          type: 'Attribute',
          primary: `^${row.name}`,
          secondary: `in ${node.title}${row.valueLabel ? `  ·  ${row.valueLabel}` : ''}`,
          badge: valueBadge(row),
          nodeId: node.id,
          rowId: row.id,
        },
      });
      for (const value of row.choices ?? (row.valueLabel ? [row.valueLabel] : [])) {
        entries.push({
          text: value,
          result: {
            key: `value:${row.id}:${value}`,
            type: 'Value',
            primary: `^${row.name} = ${value}`,
            secondary: `in ${node.title}`,
            badge: valueBadge(row),
            nodeId: node.id,
            rowId: row.id,
          },
        });
      }
    }
  }
  for (const rule of rules) {
    entries.push({
      text: rule.production,
      result: {
        key: `rule:${rule.uri}\0${rule.production}`,
        type: 'Rule',
        primary: rule.production,
        secondary: `${fileName(rule.uri)}  ·  tests ${rule.tested.size}, creates ${rule.created.size}`,
        rule,
      },
    });
  }
  return new Fuse(entries, {
    keys: ['text'],
    includeScore: true,
    threshold: 0.4,
    ignoreLocation: true,
  });
}

/**
 * Spotlight-style results: exact substring matches first (prefix matches before
 * infix), then similar ("fuzzy") matches by Fuse score. Very short queries only
 * match literally, since fuzzy matching a 1–2 character query is just noise.
 */
function findResults(index: Fuse<SearchEntry>, query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return [];
  }
  const scored = index
    .search(q, { limit: 300 })
    .map(hit => {
      const text = hit.item.text.toLowerCase();
      const fuzzy = !text.includes(q);
      const score = fuzzy ? 1 + (hit.score ?? 1) : text.startsWith(q) ? 0 : 0.5;
      return { ...hit.item.result, fuzzy, score };
    })
    .filter(r => !r.fuzzy || q.length >= 3);

  // An attribute hit already covers its own value hits; keep one value hit per row otherwise.
  const attributeRows = new Set(scored.filter(r => r.type === 'Attribute').map(r => r.rowId));
  const valueRows = new Set<string>();
  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        RESULT_ORDER.indexOf(a.type) - RESULT_ORDER.indexOf(b.type) ||
        a.primary.localeCompare(b.primary)
    )
    .filter(r => {
      if (r.type !== 'Value') {
        return true;
      }
      if (attributeRows.has(r.rowId) || valueRows.has(r.rowId!)) {
        return false;
      }
      valueRows.add(r.rowId!);
      return true;
    })
    .slice(0, 60);
}

function SearchPalette({
  query,
  results,
  active,
  filters,
  onQuery,
  onFilters,
  onActive,
  onPick,
  onClose,
}: {
  query: string;
  results: SearchResult[];
  active: number;
  filters: ReadonlySet<string>;
  onFilters: (f: ReadonlySet<string>) => void;
  onQuery: (q: string) => void;
  onActive: (i: number) => void;
  onPick: (r: SearchResult) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className="spot-backdrop" onMouseDown={onClose}>
      <div className="spot" onMouseDown={e => e.stopPropagation()}>
        <input
          ref={input}
          className="spot-input"
          placeholder="Search vertices, attributes, values, rules…"
          value={query}
          onChange={e => onQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && results.length > 0) {
              e.preventDefault();
              onActive((active + 1) % results.length);
            } else if (e.key === 'ArrowUp' && results.length > 0) {
              e.preventDefault();
              onActive((active - 1 + results.length) % results.length);
            } else if (e.key === 'Enter' && results[active]) {
              onPick(results[active]);
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
        />
        <div className="spot-filters">
          {SEARCH_FILTERS.map(f => (
            <button
              key={f.id}
              className={`spot-filter${filters.has(f.id) ? ' on' : ''}`}
              onClick={() => {
                const next = new Set(filters);
                if (!next.delete(f.id)) {
                  next.add(f.id);
                }
                onFilters(next);
                input.current?.focus();
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        {query.trim() && (
          <ul className="spot-results" ref={list} role="listbox">
            {results.length === 0 && <li className="spot-empty">No results</li>}
            {results.map((r, i) => (
              <li
                key={r.key}
                role="option"
                aria-selected={i === active}
                className={`spot-item${i === active ? ' active' : ''}${r.kind ? ` kind-${r.kind}` : ''}`}
                onMouseMove={() => i !== active && onActive(i)}
                onClick={() => onPick(r)}
              >
                <span className={`spot-type type-${r.type.replace(/\s+/g, '-').toLowerCase()}`}>
                  {r.type}
                </span>
                <span className="spot-primary">{r.primary}</span>
                {r.badge && <span className="spot-badge">{r.badge}</span>}
                {r.fuzzy && (
                  <span className="spot-fuzzy" title="Similar match, not an exact one">
                    ≈ similar
                  </span>
                )}
                <span className="spot-secondary">{r.secondary}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Collapsed owning edges that currently hide `nodeId`, nearest ancestor last. */
function collapsedAncestorEdges(
  graph: DatamapGraph,
  nodeId: string,
  collapsedRowIds: ReadonlySet<string>
): string[] {
  const parentEdge = new Map<string, { id: string; source: string }>();
  for (const e of graph.edges) {
    if (isOwningEdge(e) && !parentEdge.has(e.target)) {
      parentEdge.set(e.target, e);
    }
  }
  const found: string[] = [];
  const seen = new Set<string>();
  let current: string | undefined = nodeId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const edge = parentEdge.get(current);
    if (!edge) {
      break;
    }
    if (collapsedRowIds.has(edge.id)) {
      found.push(edge.id);
    }
    current = edge.source;
  }
  return found;
}

/** Follows the VS Code theme (kept live via the body class VS Code toggles on theme change). */
function useVsCodeColorMode(): 'light' | 'dark' {
  const read = () =>
    document.body.classList.contains('vscode-light') ||
    document.body.classList.contains('vscode-high-contrast-light')
      ? 'light'
      : 'dark';
  const [mode, setMode] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setMode(read()));
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return mode;
}

interface NodeMenu {
  x: number;
  y: number;
  nodeId: string;
}

/** Menu opened from a vertex's file icon: jump to its file or folder. */
function NodeContextMenu({
  menu,
  node,
  onClose,
}: {
  menu: NodeMenu;
  node: GraphNode | undefined;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  if (!node) {
    return null;
  }
  return (
    <div className="ctx-backdrop" onMouseDown={onClose} onContextMenu={e => e.preventDefault()}>
      <ul
        className="ctx-menu"
        style={{ left: menu.x, top: menu.y }}
        onMouseDown={e => e.stopPropagation()}
      >
        <li className="ctx-title">{node.title}</li>
        {node.targets.length === 0 && <li className="ctx-empty">No file associated</li>}
        {node.targets.map((target, index) => (
          <li
            key={target.path + target.kind}
            className="ctx-item"
            title={target.path}
            onClick={() => {
              post({ type: 'openTarget', nodeId: node.id, index });
              onClose();
            }}
          >
            {target.kind === 'folder' ? '📁' : '📄'} {target.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface ViewSettings {
  showRuleUsage: boolean;
  tidyEdges: boolean;
}

export interface GraphCanvasProps {
  graph: DatamapGraph;
  usage: GraphUsage | null;
  settings: ViewSettings;
  /** An overlay's marks on rows and nodes (gold trace viewer); none by default. */
  marks?: GraphMarks | null;
  /** Show only what `marks` marks (`traceGraph`). */
  traceOnly?: boolean;
  /** Buttons on a row, next to the editing ones; clicks go to `onRowAction`. */
  rowActions?: (row: GraphRow, mark: RowMark | undefined) => RowAction[];
  onRowAction?: (action: string, row: GraphRow) => void;
  /** Show this node and select the row; a new `seq` asks again. */
  focus?: GraphFocus | null;
  /** Called when the selected row changes (null: none). */
  onSelectionChange?: (rowId: string | null) => void;
}

export function GraphCanvas({
  graph: fullGraph,
  usage,
  settings,
  marks = null,
  traceOnly = false,
  rowActions,
  onRowAction,
  focus = null,
  onSelectionChange,
}: GraphCanvasProps) {
  // Both come from the `soar-dev-tools.graph.*` VS Code settings.
  const { showRuleUsage: showUsage, tidyEdges } = settings;
  const graph = useMemo(
    () => (traceOnly && marks ? traceGraph(fullGraph, marks) : fullGraph),
    [fullGraph, traceOnly, marks]
  );
  const [hoverFact, setHoverFact] = useState<string | null>(null);
  const [collapsedRowIds, setCollapsedRowIds] = useState<ReadonlySet<string>>(new Set());
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [ruleKey, setRuleKey] = useState<string>('');
  const { fitView } = useReactFlow();
  const colorMode = useVsCodeColorMode();
  const [nodeMenu, setNodeMenu] = useState<NodeMenu | null>(null);
  const onOpenFileMenu = useCallback(
    (nodeId: string, anchor: DOMRect) =>
      setNodeMenu({ x: anchor.left, y: anchor.bottom + 2, nodeId }),
    []
  );
  const [spotOpen, setSpotOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeResult, setActiveResult] = useState(0);
  const [filters, setFilters] = useState<ReadonlySet<string>>(new Set());
  const [legendOpen, setLegendOpen] = useState(false);
  const pendingFocus = useRef<string | null>(null);

  const onSelectRow = useCallback(
    (row: GraphRow) => setSelectedRowId(prev => (prev === row.id ? null : row.id)),
    []
  );
  const onToggleRow = useCallback(
    (row: GraphRow) =>
      setCollapsedRowIds(prev => {
        const next = new Set(prev);
        if (!next.delete(row.id)) {
          next.add(row.id);
        }
        return next;
      }),
    []
  );

  const rules = useMemo(() => collectRules(usage), [usage]);
  const rule = useMemo(
    () => rules.find(r => `${r.uri}\0${r.production}` === ruleKey) ?? null,
    [rules, ruleKey]
  );
  const openRef = useCallback((ref: AttributeReference) => {
    post({ type: 'openReference', uri: ref.uri, line: ref.line });
    setRuleKey(`${ref.uri}\0${ref.production}`);
  }, []);

  const hidden = useMemo(() => computeHidden(graph, collapsedRowIds), [graph, collapsedRowIds]);
  const shownUsage = showUsage ? usage : null;

  const searchIndex = useMemo(() => buildSearchIndex(graph, rules), [graph, rules]);
  const results = useMemo(() => {
    const found = findResults(searchIndex, query);
    if (filters.size === 0) {
      return found;
    }
    const allowed = new Set(SEARCH_FILTERS.filter(f => filters.has(f.id)).flatMap(f => f.types));
    return found.filter(r => allowed.has(r.type));
  }, [searchIndex, query, filters]);
  const currentResult = spotOpen ? (results[activeResult] ?? null) : null;
  const search = useMemo<SearchUi>(() => {
    const located = spotOpen ? results.filter(r => r.nodeId) : [];
    return {
      active: located.length > 0,
      rowIds: new Set(located.flatMap(r => (r.rowId ? [r.rowId] : []))),
      titleIds: new Set(located.flatMap(r => (r.rowId ? [] : [r.nodeId!]))),
      nodeIds: new Set(located.map(r => r.nodeId!)),
      current: currentResult?.nodeId
        ? { nodeId: currentResult.nodeId, rowId: currentResult.rowId }
        : null,
    };
  }, [spotOpen, results, currentResult]);

  const closeSpot = useCallback(() => {
    setSpotOpen(false);
    setQuery('');
    setActiveResult(0);
  }, []);

  const pickResult = useCallback(
    (result: SearchResult) => {
      closeSpot();
      if (result.rule) {
        // Show what one rule touches: highlight the rule, frame its attributes.
        const rule = result.rule;
        setRuleKey(`${rule.uri}\0${rule.production}`);
        const names = new Set([...rule.tested, ...rule.created]);
        const ids = graph.nodes
          .filter(n => !hidden.has(n.id) && n.rows.some(r => names.has(r.name)))
          .map(n => ({ id: n.id }));
        if (ids.length > 0) {
          setTimeout(() => void fitView({ nodes: ids, padding: 0.2, duration: 300 }), 50);
        }
        return;
      }
      const nodeId = result.nodeId!;
      setSelectedRowId(result.rowId ?? null);
      // Targets inside collapsed subtrees: expand the path first; the layout effect then focuses.
      const toExpand = collapsedAncestorEdges(graph, nodeId, collapsedRowIds);
      if (toExpand.length > 0) {
        pendingFocus.current = nodeId;
        setCollapsedRowIds(prev => new Set([...prev].filter(id => !toExpand.includes(id))));
      } else {
        setTimeout(
          () =>
            void fitView({ nodes: [{ id: nodeId }], padding: 0.8, maxZoom: 1.2, duration: 300 }),
          50
        );
      }
    },
    [closeSpot, graph, hidden, collapsedRowIds, fitView]
  );

  useEffect(() => onSelectionChange?.(selectedRowId), [selectedRowId, onSelectionChange]);

  // An overlay asks to show a node: expand what hides it, select the row, then frame it.
  useEffect(() => {
    if (!focus) {
      return;
    }
    setSelectedRowId(focus.rowId ?? null);
    const toExpand = collapsedAncestorEdges(graph, focus.nodeId, collapsedRowIds);
    if (toExpand.length > 0) {
      pendingFocus.current = focus.nodeId;
      setCollapsedRowIds(prev => new Set([...prev].filter(id => !toExpand.includes(id))));
      return;
    }
    const t = setTimeout(
      () =>
        void fitView({ nodes: [{ id: focus.nodeId }], padding: 0.8, maxZoom: 1.2, duration: 300 }),
      120
    );
    return () => clearTimeout(t);
    // Only a new request moves the view; later graph changes keep the user's perspective.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);

  // Cmd/Ctrl+F opens the Spotlight-style search while the view has focus.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSpotOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const {
    flowNodes: layoutNodes,
    flowEdges,
    layoutKey,
  } = useMemo(() => {
    const visible = graph.nodes.filter(n => !hidden.has(n.id));
    const visibleIds = new Set(visible.map(n => n.id));
    const visibleEdges = graph.edges.filter(
      e => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    const g = new Graph();
    g.setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 140 });
    g.setDefaultEdgeLabel(() => ({}));
    const sizes = new Map(visible.map(n => [n.id, nodeSize(n)]));
    for (const n of visible) {
      g.setNode(n.id, sizes.get(n.id)!);
    }
    // Only owning edges shape the ranking; link edges (cycles, shared targets) would distort it.
    for (const e of visibleEdges) {
      if (e.kind !== 'link') {
        g.setEdge(e.source, e.target);
      }
    }
    layout(g);

    let tops: Map<string, number> | undefined;
    if (tidyEdges) {
      const rowIndex = new Map<string, number>();
      for (const n of visible) {
        n.rows.forEach((r, i) => rowIndex.set(r.id, i));
      }
      tops = orderRanksByRows(
        visible.map(n => {
          const pos = g.node(n.id);
          const size = sizes.get(n.id)!;
          return { id: n.id, x: pos.x, y: pos.y - size.height / 2, height: size.height };
        }),
        visibleEdges.map(e => ({
          source: e.source,
          target: e.target,
          sourceOffset:
            HEADER_HEIGHT + ROWS_PADDING / 2 + ((rowIndex.get(e.id) ?? 0) + 0.5) * ROW_HEIGHT,
        })),
        24
      );
    }

    const ui: RowUi = {
      onOpenFileMenu,
      search,
      selectedRowId,
      collapsedRowIds,
      usage: shownUsage,
      rule,
      onSelectRow,
      onToggleRow,
      readOnly: graph.readOnly === true,
      marks,
      onHoverFact: setHoverFact,
      rowActions,
      onRowAction,
    };
    const flowNodes: VertexFlowNode[] = visible.map(n => {
      const pos = g.node(n.id);
      const size = sizes.get(n.id)!;
      return {
        id: n.id,
        type: 'vertex',
        position: { x: pos.x - size.width / 2, y: tops?.get(n.id) ?? pos.y - size.height / 2 },
        width: size.width,
        height: size.height,
        data: { node: n, ui },
      };
    });
    const flowEdges: Edge[] = visibleEdges.map(e => {
      const selected = e.id === selectedRowId;
      const mark = marks?.rows[e.id];
      const changeColor = e.proposal
        ? WM_PROPOSAL_COLOR
        : e.change === 'added'
          ? WM_ADDED_COLOR
          : e.change === 'removed'
            ? WM_REMOVED_COLOR
            : undefined;
      const color =
        e.kind === 'substate'
          ? '#a855f7'
          : selected
            ? SELECTED_EDGE_COLOR
            : (changeColor ??
              (mark ? MARK_COLORS[mark.kind] : e.kind === 'instance' ? INSTANCE_COLOR : '#888888'));
      return {
        id: e.id,
        source: e.source,
        sourceHandle: e.id,
        target: e.target,
        targetHandle: 'in',
        zIndex: selected ? 10 : 0,
        interactionWidth: 24,
        className: selected ? 'edge-selected' : undefined,
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: {
          stroke: color,
          strokeWidth:
            selected || (mark && mark.kind !== 'anchor')
              ? 3
              : e.kind === 'substate' || changeColor || mark
                ? 2.5
                : 1.5,
          strokeDasharray:
            e.change === 'removed' || e.kind === 'link' || mark?.kind === 'anchor'
              ? '6 4'
              : e.kind === 'substate'
                ? '2 4'
                : e.kind === 'instance'
                  ? '3 3'
                  : undefined,
        },
      };
    });
    return {
      flowNodes,
      flowEdges,
      layoutKey: visible.map(n => n.id).join('|') + (tidyEdges ? '|tidy' : ''),
    };
    // selection/usage/rule only restyle, but share one pass with the (cheap) layout.
  }, [
    graph,
    hidden,
    selectedRowId,
    collapsedRowIds,
    shownUsage,
    rule,
    search,
    onSelectRow,
    onToggleRow,
    onOpenFileMenu,
    tidyEdges,
    marks,
    rowActions,
    onRowAction,
  ]);

  // Nodes are draggable (which also makes them receive pointer events — React Flow
  // disables them otherwise, which broke row clicks). Dragged positions override the
  // computed layout until the set of visible nodes changes.
  const [nodes, setNodes, onNodesChange] = useNodesState<VertexFlowNode>([]);
  const dragged = useRef(new Map<string, { x: number; y: number }>());
  const lastLayoutKey = useRef(layoutKey);

  useEffect(() => {
    if (lastLayoutKey.current !== layoutKey) {
      lastLayoutKey.current = layoutKey;
      dragged.current.clear();
    }
    setNodes(prev => {
      const previous = new Map(prev.map(n => [n.id, n]));
      return layoutNodes.map(n => ({
        ...previous.get(n.id),
        ...n,
        position: dragged.current.get(n.id) ?? n.position,
      }));
    });
  }, [layoutNodes, layoutKey, setNodes]);

  // Move the viewport only for the first layout of a project and for search focus; collapsing,
  // expanding or reloading the same datamap must keep the user's current perspective.
  const fittedRoot = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const target = pendingFocus.current;
      pendingFocus.current = null;
      if (target) {
        void fitView({ nodes: [{ id: target }], padding: 0.8, maxZoom: 1.2, duration: 300 });
      } else if (fittedRoot.current !== graph.rootId) {
        fittedRoot.current = graph.rootId;
        void fitView({ padding: 0.1, duration: 150 });
      }
    }, 80);
    return () => clearTimeout(t);
  }, [layoutKey, graph.rootId, fitView]);

  return (
    <div className="app">
      {hoverFact && (
        <style>{`.attr-row[data-fact="${CSS.escape(hoverFact)}"] { outline: 2px solid ${MARK_COLORS.key}; outline-offset: -2px; }`}</style>
      )}
      <div className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStop={(_, node) => dragged.current.set(node.id, node.position)}
          nodesConnectable={false}
          nodesDraggable
          elementsSelectable={false}
          minZoom={0.05}
          maxZoom={2.5}
          onlyRenderVisibleElements
          onEdgeClick={(_, edge) => setSelectedRowId(prev => (prev === edge.id ? null : edge.id))}
          onPaneClick={() => {
            setSelectedRowId(null);
            setRuleKey('');
          }}
          colorMode={colorMode}
        >
          <Background />
          <Controls showInteractive={false}>
            <ControlButton
              onClick={() => setSpotOpen(true)}
              title={`Search the datamap (${navigator.platform.includes('Mac') ? '⌘F' : 'Ctrl+F'})`}
              aria-label="Search"
            >
              <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <circle cx="6.5" cy="6.5" r="4.5" />
                <path d="M10 10l4.5 4.5" strokeLinecap="round" />
              </svg>
            </ControlButton>
          </Controls>
        </ReactFlow>
        {graph.changes && (
          <span className="wm-changes" title="Working memory changes since the previous stop">
            <span className="wm-added-count">+{graph.changes.added}</span>{' '}
            <span className="wm-removed-count">−{graph.changes.removed}</span>
          </span>
        )}
        <div className={`legend${legendOpen ? ' open' : ''}`}>
          {legendOpen && (
            <div className="legend-body">
              {KIND_LABELS.map(([kind, label]) => (
                <span key={kind} className={`kind-${kind}`}>
                  <i className="swatch" />
                  {label}
                </span>
              ))}
              {marks && (
                <>
                  <span className="mark-legend mark-legend-key">key element</span>
                  <span className="mark-legend mark-legend-support">support</span>
                  <span className="mark-legend mark-legend-anchor">
                    anchor (joins it to a state)
                  </span>
                </>
              )}
              {graph.changes && (
                <>
                  <span className="wm-key wm-added">new</span>
                  <span className="wm-key wm-removed">retracted</span>
                  <span className="wm-key wm-proposal">proposed</span>
                </>
              )}
              {showUsage && (
                <>
                  <span className="usage-key usage-tested-not-created">tested, never created</span>
                  <span className="usage-key usage-created-not-tested">created, never tested</span>
                  <span className="usage-key usage-unused">unused</span>
                </>
              )}
            </div>
          )}
          <button className="legend-toggle" onClick={() => setLegendOpen(o => !o)}>
            {legendOpen ? '▾' : '▸'} Legend
          </button>
        </div>
      </div>
      <DetailPanel graph={graph} rowId={selectedRowId} usage={shownUsage} onOpen={openRef} />
      {nodeMenu && (
        <NodeContextMenu
          menu={nodeMenu}
          node={graph.nodes.find(n => n.id === nodeMenu.nodeId)}
          onClose={() => setNodeMenu(null)}
        />
      )}
      {spotOpen && (
        <SearchPalette
          query={query}
          results={results}
          active={activeResult}
          filters={filters}
          onFilters={f => {
            setFilters(f);
            setActiveResult(0);
          }}
          onQuery={q => {
            setQuery(q);
            setActiveResult(0);
          }}
          onActive={setActiveResult}
          onPick={pickResult}
          onClose={closeSpot}
        />
      )}
    </div>
  );
}
