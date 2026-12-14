/**
 * Browser-side entry of the gold trace viewer (`src/goldTrace/goldTracePanel.ts`). Bundled by
 * esbuild into dist/goldTraceWebview.{js,css}. Left: the items, the selected item with its
 * question and gold trace, the decision log of the cycle on screen and the ways to add an
 * element. Middle: the graph canvas with the gold trace's marks. Right: the episode bar, after
 * Time Machine: now at the bottom, older episodes above. The host owns all data; this page
 * only shows it and posts what the user does.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import type { DatamapGraph, GraphRow } from '../datamap/datamapGraph.js';
import type {
  GoldElementView,
  GoldItemSummary,
  GoldItemView,
  GoldTimeline,
  GoldView,
} from '../goldTrace/goldMarks.js';
import { spanLanes } from '../goldTrace/goldMarks.js';
import {
  GraphCanvas,
  type GraphFocus,
  type GraphMarks,
  type RowAction,
  type RowMark,
  type ViewSettings,
} from './graphCanvas.js';
import { post } from './vscodeApi.js';
import './goldTraceWebview.css';

type Schema = Record<string, { required: string[]; optional: string[] }>;

interface ListedElement {
  identity: string;
  text: string;
  element: Record<string, unknown>;
}

interface Decision {
  state: string;
  level: number;
  elements: ListedElement[];
}

interface RulesResult {
  total: number;
  rules: { name: string; body: string; line: number | null; count?: number }[];
}

interface DatamapResult {
  total: number;
  lines: { state: string; path: string; type: string }[];
}

interface Status {
  busy?: string | null;
  error?: string;
  done?: string;
}

/** An element's identity as the helper writes it (Python's `json.dumps`: `", "` between the parts). */
function identityOf(...parts: unknown[]): string {
  return `[${parts.map(p => JSON.stringify(p ?? null)).join(', ')}]`;
}

const KIND_SIGN: Record<string, string> = { key: '★', support: '•', anchor: '⚓' };
const BEHAVIORS: Record<string, string> = {
  gold: 'gold',
  hand: 'hand',
  fixed: 'fixed',
  abstain: 'abstain',
};

function viewLabel(view: GoldView, episodes: number, cycle: number): string {
  return view === 'now'
    ? `Now: the snapshot after cycle ${cycle}`
    : `Episode ${view} of ${episodes}: the state after cycle ${view}`;
}

/** A fact of the item's gold trace: its name and whether its forms are key elements. */
interface Fact {
  name: string;
  key: boolean;
}

/** The facts of the item on screen, for every list that can add an element to one. */
const FactsContext = createContext<readonly Fact[]>([]);

/** The facts of a gold trace in its order, from the annotated elements. */
function factsOf(gold: readonly GoldElementView[]): Fact[] {
  const facts: Fact[] = [];
  for (const g of gold) {
    if (g.fact && g.kind !== 'anchor' && !facts.some(f => f.name === g.fact)) {
      facts.push({ name: g.fact, key: g.kind === 'key' });
    }
  }
  return facts;
}

/** A menu that makes an element one more form of a fact of the trace (gold.py's `add_to_fact`). */
function FactPicker({
  element,
  except,
}: {
  element: Record<string, unknown>;
  except?: string | null;
}) {
  const facts = useContext(FactsContext).filter(f => f.name !== except);
  if (facts.length === 0) {
    return null;
  }
  return (
    <select
      className="gt-fact-picker"
      value=""
      title="Add it to the gold trace as one more form of a fact: a key element if the fact's forms are"
      onChange={e => {
        if (e.target.value) {
          post({ type: 'addToFact', element, fact: e.target.value });
        }
      }}
    >
      <option value="">→ fact</option>
      {facts.map(f => (
        <option key={f.name} value={f.name}>
          {f.key ? '★' : '•'} {f.name}
        </option>
      ))}
    </select>
  );
}

/** Buttons that add an element of a list (decision log, rules, datamap, preferences). */
function AddButtons({
  element,
  inGold,
  writable,
}: {
  element: Record<string, unknown>;
  inGold?: string;
  writable: boolean;
}) {
  if (inGold) {
    return <span className={`gt-badge gt-badge-${inGold}`}>{inGold}</span>;
  }
  if (!writable) {
    return null;
  }
  return (
    <span className="gt-add-buttons">
      <button
        title="Add to the gold trace as a key element"
        onClick={() => post({ type: 'addElement', element, key: true })}
      >
        ★
      </button>
      <button
        title="Add to the gold trace (support)"
        onClick={() => post({ type: 'addElement', element, key: false })}
      >
        +
      </button>
      <FactPicker element={element} />
    </span>
  );
}

function Section({
  title,
  children,
  open: initiallyOpen = true,
  extra,
}: {
  title: string;
  children: ReactNode;
  open?: boolean;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <section className="gt-section">
      <header className="gt-section-title" onClick={() => setOpen(o => !o)}>
        <span>{open ? '▾' : '▸'}</span> {title}
        {extra && <span className="gt-section-extra">{extra}</span>}
      </header>
      {open && <div className="gt-section-body">{children}</div>}
    </section>
  );
}

function ItemPicker({ items, current }: { items: GoldItemSummary[]; current: string | undefined }) {
  const [agent, setAgent] = useState('');
  const [query, setQuery] = useState('');
  const agents = useMemo(() => [...new Set(items.map(i => i.agent))].sort(), [items]);
  const q = query.toLowerCase();
  const shown = items.filter(
    i =>
      (!agent || i.agent === agent) &&
      (!q ||
        i.id.includes(q) ||
        i.question.en.toLowerCase().includes(q) ||
        i.question.de.toLowerCase().includes(q))
  );
  return (
    <div className="gt-picker">
      <div className="gt-picker-filters">
        <select value={agent} onChange={e => setAgent(e.target.value)}>
          <option value="">every agent</option>
          {agents.map(a => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <input
          placeholder="search id or question"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      <ul className="gt-items">
        {shown.map(i => (
          <li
            key={i.id}
            className={i.id === current ? 'selected' : ''}
            onClick={() => post({ type: 'selectItem', id: i.id })}
            title={`${i.agent} · ${i.behavior} · ${i.elements} elements, ${i.keys} key`}
          >
            <span className="gt-item-id">{i.id}</span>
            <span className={`gt-badge gt-behavior-${i.behavior}`}>
              {BEHAVIORS[i.behavior] ?? i.behavior}
            </span>
            <div className="gt-item-q">{i.question.en}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ItemCard({ item }: { item: GoldItemView }) {
  return (
    <div className="gt-card">
      <div className="gt-meta">
        {item.agent} · cycle {item.cycle} · {item.expected_behavior} · {item.query_kind} ·{' '}
        {item.category}/{item.subcategory}
      </div>
      <div className="gt-q">
        <b>EN</b> {item.question.en}
      </div>
      <div className="gt-q">
        <b>DE</b> {item.question.de}
      </div>
      {item.answer?.en && (
        <div className="gt-a">
          <b>Answer</b> {item.answer.en}
        </div>
      )}
      {item.answer?.de && (
        <div className="gt-a">
          <b>Antwort</b> {item.answer.de}
        </div>
      )}
      {item.rationale && <div className="gt-rationale">{item.rationale}</div>}
      {item.problems.length > 0 ? (
        <ul className="gt-problems">
          {item.problems.map(p => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : (
        <div className="gt-ok">✓ gold.py finds no problem</div>
      )}
      {!item.writable && <div className="gt-warn">{item.why_not}</div>}
    </div>
  );
}

function GoldList({ item, onEdit }: { item: GoldItemView; onEdit: (g: GoldElementView) => void }) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [fact, setFact] = useState('');
  const [key, setKey] = useState<'keep' | 'key' | 'support'>('keep');
  useEffect(() => setChecked(new Set()), [item.id]);
  const annotated = item.gold.filter(g => g.kind !== 'anchor');
  const anchors = item.gold.filter(g => g.kind === 'anchor');
  // Elements in the order of the trace; the forms of one fact together, where its first form is.
  const groups: { fact: string | null; elements: GoldElementView[] }[] = [];
  for (const g of annotated) {
    const group = g.fact ? groups.find(x => x.fact === g.fact) : undefined;
    if (group) {
      group.elements.push(g);
    } else {
      groups.push({ fact: g.fact ?? null, elements: [g] });
    }
  }
  const toggle = (identity: string) =>
    setChecked(prev => {
      const next = new Set(prev);
      if (!next.delete(identity)) {
        next.add(identity);
      }
      return next;
    });
  const row = (g: GoldElementView) => (
    <li
      key={g.identity + g.kind}
      className={`gt-el gt-el-${g.kind}`}
      title={`${g.type}${g.added ? `, added ${g.added.date}${g.added.via ? ' in the viewer' : ` from ${g.added.run}`}` : ''}`}
    >
      {g.kind !== 'anchor' && item.writable && (
        <input
          type="checkbox"
          checked={checked.has(g.identity)}
          onChange={() => toggle(g.identity)}
        />
      )}
      <span className="gt-kind">{KIND_SIGN[g.kind]}</span>
      <span
        className="gt-text"
        onClick={() => post({ type: 'focusElement', identity: g.identity })}
      >
        {g.text}
      </span>
      {g.added && <span className="gt-added">added</span>}
      {g.kind === 'anchor' && item.writable && (
        <span className="gt-el-actions">
          <FactPicker element={g.element} />
        </span>
      )}
      {g.kind !== 'anchor' && item.writable && (
        <span className="gt-el-actions">
          <button
            title={g.kind === 'key' ? 'No longer a key element' : 'Make it a key element'}
            onClick={() =>
              post({
                type: 'elementAction',
                action: g.kind === 'key' ? 'unkey' : 'key',
                identity: g.identity,
              })
            }
          >
            {g.kind === 'key' ? '☆' : '★'}
          </button>
          <FactPicker element={g.element} except={g.fact} />
          <button title="Edit (replace it)" onClick={() => onEdit(g)}>
            ✎
          </button>
          <button
            title="Remove from the gold trace"
            onClick={() => post({ type: 'elementAction', action: 'remove', identity: g.identity })}
          >
            ✕
          </button>
        </span>
      )}
    </li>
  );
  return (
    <div className="gt-gold">
      <ul className="gt-els">
        {groups.map((group, i) =>
          group.fact ? (
            <li key={`fact-${group.fact}`} className="gt-fact">
              <div className="gt-fact-title">
                fact <b>{group.fact}</b>
                {item.writable && (
                  <button
                    title="Take its forms out of the fact"
                    onClick={() =>
                      post({ type: 'ungroup', identities: group.elements.map(g => g.identity) })
                    }
                  >
                    ungroup
                  </button>
                )}
              </div>
              <ul>{group.elements.map(row)}</ul>
            </li>
          ) : (
            <span key={`lone-${i}`}>{group.elements.map(row)}</span>
          )
        )}
      </ul>
      {anchors.length > 0 && (
        <details className="gt-anchors">
          <summary>
            {anchors.length} anchor{anchors.length > 1 ? 's' : ''}: what joins the trace to a state
          </summary>
          <ul className="gt-els">{anchors.map(row)}</ul>
        </details>
      )}
      {checked.size > 0 && (
        <div className="gt-group-bar">
          <span>{checked.size} checked:</span>
          <input placeholder="fact name" value={fact} onChange={e => setFact(e.target.value)} />
          <select value={key} onChange={e => setKey(e.target.value as typeof key)}>
            <option value="keep">key as they are</option>
            <option value="key">all key elements</option>
            <option value="support">no key element</option>
          </select>
          <button
            disabled={!fact}
            onClick={() =>
              post({
                type: 'group',
                identities: [...checked],
                fact,
                key: key === 'keep' ? null : key === 'key',
              })
            }
          >
            group as one fact
          </button>
          <button onClick={() => post({ type: 'ungroup', identities: [...checked] })}>
            ungroup
          </button>
          <button onClick={() => setChecked(new Set())}>clear</button>
        </div>
      )}
    </div>
  );
}

function CycleLog({
  n,
  decisions,
  goldIds,
  writable,
}: {
  n: number;
  decisions: Decision[];
  goldIds: Map<string, string>;
  writable: boolean;
}) {
  if (decisions.length === 0) {
    return <div className="gt-empty">No decision of cycle {n} is logged (no competition).</div>;
  }
  return (
    <div className="gt-cycle">
      {decisions.map(d => (
        <div key={d.state} className="gt-decision">
          <div className="gt-decision-state">
            {d.state} (level {d.level})
          </div>
          <ul className="gt-els">
            {d.elements.map(e => (
              <li key={e.identity} className={`gt-el gt-log-${String(e.element.type)}`}>
                <span className="gt-text">{e.text}</span>
                <AddButtons
                  element={e.element}
                  inGold={goldIds.get(e.identity)}
                  writable={writable}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function selectorOf(element: Record<string, unknown>, schema: Schema): Record<string, string> {
  const fields = schema[String(element.type)];
  if (!fields) {
    return {};
  }
  return Object.fromEntries(
    [...fields.required, ...fields.optional]
      .filter(f => element[f] !== undefined && element[f] !== null)
      .map(f => [
        f,
        typeof element[f] === 'string' ? (element[f] as string) : JSON.stringify(element[f]),
      ])
  );
}

/** A field as the helper takes it: numbers, and JSON (lists, null) where it parses. */
function fieldValue(field: string, text: string): unknown {
  if (['cycle', 'episode'].includes(field) && /^\d+$/.test(text.trim())) {
    return Number(text.trim());
  }
  if (field === 'where') {
    return JSON.parse(text);
  }
  return text;
}

function AddPanel({
  schema,
  agent,
  writable,
  prefill,
  replacing,
  onDoneReplacing,
  rules,
  datamap,
  prefs,
  goldIds,
}: {
  schema: Schema;
  agent: string;
  writable: boolean;
  prefill: Record<string, unknown> | null;
  replacing: GoldElementView | null;
  onDoneReplacing: () => void;
  rules: RulesResult | null;
  datamap: DatamapResult | null;
  prefs: { slot: string; prefs: ListedElement[] } | null;
  goldIds: Map<string, string>;
}) {
  const [tab, setTab] = useState<'form' | 'rules' | 'datamap' | 'prefs'>('form');
  const [type, setType] = useState('wme');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [key, setKey] = useState(false);
  const [fact, setFact] = useState('');
  const facts = useContext(FactsContext);
  const [ruleQuery, setRuleQuery] = useState('');
  const [dmQuery, setDmQuery] = useState('');
  const [openRule, setOpenRule] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const fill = useCallback(
    (element: Record<string, unknown>) => {
      setType(String(element.type));
      setFields(selectorOf(element, schema));
      setFormError(null);
    },
    [schema]
  );
  useEffect(() => {
    if (prefill) {
      fill(prefill);
    }
  }, [prefill, fill]);
  useEffect(() => {
    if (replacing) {
      fill(replacing.element);
      setTab('form');
    }
  }, [replacing, fill]);
  // A new agent: the searches start again.
  useEffect(() => {
    setRuleQuery('');
    setDmQuery('');
  }, [agent]);
  // The facts are the item's: a fact of another item is no choice.
  useEffect(() => {
    if (fact && !facts.some(f => f.name === fact)) {
      setFact('');
    }
  }, [facts, fact]);

  const spec = schema[type] ?? { required: [], optional: [] };
  const submit = () => {
    try {
      const element: Record<string, unknown> = { type };
      for (const f of [...spec.required, ...spec.optional]) {
        const text = fields[f];
        if (text !== undefined && text !== '') {
          element[f] = fieldValue(f, text);
        }
      }
      setFormError(null);
      if (replacing) {
        post({ type: 'replaceElement', identity: replacing.identity, element });
        onDoneReplacing();
      } else if (fact) {
        post({ type: 'addToFact', element, fact });
      } else {
        post({ type: 'addElement', element, key });
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  };
  const ruleElement = (name: string, excerpt?: string) =>
    excerpt ? { type: 'rule', name, excerpt } : { type: 'rule', name };

  return (
    <div className="gt-addpanel">
      <div className="gt-tabs">
        {(['form', 'rules', 'datamap', 'prefs'] as const).map(t => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'form' ? (replacing ? 'edit' : 'element') : t === 'prefs' ? 'preferences' : t}
          </button>
        ))}
      </div>
      {tab === 'form' && (
        <div className="gt-form">
          {replacing && <div className="gt-hint">Replacing {replacing.text}</div>}
          <label>
            type
            <select value={type} onChange={e => setType(e.target.value)}>
              {Object.keys(schema).map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {[...spec.required, ...spec.optional].map(f => (
            <label key={f}>
              {f}
              {spec.optional.includes(f) ? ' (optional)' : ''}
              <input
                value={fields[f] ?? ''}
                placeholder={f === 'where' ? '[["winner_name", "=", "pour"]]' : ''}
                onChange={e => setFields(prev => ({ ...prev, [f]: e.target.value }))}
              />
            </label>
          ))}
          {!replacing && (
            <label className="gt-check">
              <input
                type="checkbox"
                checked={fact ? (facts.find(f => f.name === fact)?.key ?? false) : key}
                disabled={!!fact}
                onChange={e => setKey(e.target.checked)}
              />{' '}
              key element
            </label>
          )}
          {!replacing && facts.length > 0 && (
            <label title="Add it as one more form of a fact of the trace; the fact decides whether it is a key element">
              form of the fact
              <select value={fact} onChange={e => setFact(e.target.value)}>
                <option value="">none (an element of its own)</option>
                {facts.map(f => (
                  <option key={f.name} value={f.name}>
                    {f.key ? '★' : '•'} {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {formError && <div className="gt-error">{formError}</div>}
          <div className="gt-form-buttons">
            <button disabled={!writable} onClick={submit}>
              {replacing ? 'replace' : 'add'}
            </button>
            {replacing && <button onClick={onDoneReplacing}>cancel</button>}
          </div>
          <div className="gt-hint">
            A row selected in the graph fills this in. Resolving fills in the rest (timetags, row
            ids) from the snapshot.
          </div>
        </div>
      )}
      {tab === 'rules' && (
        <div className="gt-search">
          <input
            placeholder="search rule names (3+ letters: also bodies)"
            value={ruleQuery}
            onChange={e => {
              setRuleQuery(e.target.value);
              post({ type: 'searchRules', query: e.target.value });
            }}
          />
          {rules && (
            <>
              <div className="gt-hint">
                {rules.total} rules. Select text in a body to add the rule with that excerpt.
              </div>
              <ul className="gt-els">
                {rules.rules.map(r => (
                  <li key={r.name} className="gt-rule">
                    <div className="gt-el">
                      <span
                        className="gt-text"
                        onClick={() => setOpenRule(o => (o === r.name ? null : r.name))}
                      >
                        {openRule === r.name ? '▾' : '▸'} {r.name}
                        {r.count !== undefined && (
                          <span className="gt-dim"> · fired {r.count}×</span>
                        )}
                      </span>
                      <AddButtons
                        element={ruleElement(r.name)}
                        inGold={goldIds.get(identityOf('rule', r.name))}
                        writable={writable}
                      />
                      {r.line && (
                        <button
                          title="Open in rules.soar"
                          onClick={() => post({ type: 'openRule', name: r.name })}
                        >
                          ↗
                        </button>
                      )}
                    </div>
                    {openRule === r.name && (
                      <div className="gt-rule-body">
                        <pre>{r.body}</pre>
                        {writable && (
                          <div className="gt-form-buttons">
                            {[true, false].map(k => (
                              <button
                                key={String(k)}
                                onClick={() => {
                                  const excerpt = window.getSelection()?.toString().trim();
                                  if (excerpt) {
                                    post({
                                      type: 'addElement',
                                      element: ruleElement(r.name, excerpt),
                                      key: k,
                                    });
                                  }
                                }}
                              >
                                {k ? '★ selection as excerpt' : '+ selection as excerpt'}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {tab === 'datamap' && (
        <div className="gt-search">
          <input
            placeholder="search the datamap's lines"
            value={dmQuery}
            onChange={e => {
              setDmQuery(e.target.value);
              post({ type: 'searchDatamap', query: e.target.value });
            }}
          />
          {datamap && (
            <>
              <div className="gt-hint">
                {datamap.total} lines, as `explain datamap` shows them to the LLM.
              </div>
              <ul className="gt-els">
                {datamap.lines.map(l => (
                  <li key={`${l.state}|${l.path}`} className="gt-el">
                    <span className="gt-text">
                      <span className="gt-dim">{l.state}:</span> ^{l.path}{' '}
                      <span className="gt-dim">{l.type}</span>
                    </span>
                    <AddButtons
                      element={{ type: 'datamap', state: l.state, path: l.path }}
                      inGold={goldIds.get(identityOf('datamap', l.state, l.path))}
                      writable={writable}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {tab === 'prefs' && (
        <div className="gt-search">
          {prefs ? (
            <>
              <div className="gt-hint">Preferences of {prefs.slot}</div>
              {prefs.prefs.length === 0 && <div className="gt-empty">none</div>}
              <ul className="gt-els">
                {prefs.prefs.map(p => (
                  <li key={p.identity} className="gt-el">
                    <span className="gt-text">{p.text}</span>
                    <AddButtons
                      element={p.element}
                      inGold={goldIds.get(p.identity)}
                      writable={writable}
                    />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="gt-hint">
              Select a row of working memory now to list its slot's preferences.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The episode bar: now at the bottom, older episodes above, the gold trace's episodes marked. */
function EpisodeBar({
  timeline,
  view,
  onSelect,
}: {
  timeline: GoldTimeline;
  view: GoldView;
  onSelect: (view: GoldView) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(400);
  const [hover, setHover] = useState<number | null>(null); // fraction of the track
  useEffect(() => {
    const el = track.current;
    if (!el) {
      return;
    }
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const n = timeline.episodes + 1; // episodes 1..E, then now
  const viewAt = (i: number): GoldView => (i === timeline.episodes ? 'now' : i + 1);
  const indexOf = (v: GoldView) => (v === 'now' ? timeline.episodes : v - 1);
  const wheel = useRef(0);
  const step = (delta: number) => {
    const i = Math.min(Math.max(indexOf(view) + delta, 0), timeline.episodes);
    if (i !== indexOf(view)) {
      onSelect(viewAt(i));
    }
  };
  const hovered = hover === null ? null : Math.min(Math.floor(hover * n), n - 1);
  const label = (i: number) => {
    const v = viewAt(i);
    const t = timeline.ticks[v === 'now' ? 'now' : String(v)];
    const parts = [
      v === 'now' ? `Now · after cycle ${timeline.cycle}` : `Episode ${v} · after cycle ${v}`,
    ];
    if (t) {
      const gold = t.key + t.support + t.anchor;
      if (gold) {
        parts.push(`${gold} gold element${gold > 1 ? 's' : ''}${t.key ? ` (${t.key} key)` : ''}`);
      }
      if (t.cycle) {
        parts.push(`${t.cycle} decision-log element${t.cycle > 1 ? 's' : ''}`);
      }
      if (t.others.length) {
        parts.push(`${t.others.length} other item${t.others.length > 1 ? 's' : ''}`);
      }
    }
    const holding =
      v === 'now' ? 0 : (timeline.spans ?? []).filter(s => s.first <= v && v <= s.last).length;
    if (holding) {
      parts.push(`${holding} episode WME${holding > 1 ? 's' : ''} of the trace hold here`);
    }
    return parts.join(' · ');
  };
  const lanes = useMemo(() => spanLanes(timeline.spans ?? []), [timeline]);
  return (
    <div className="tm-bar">
      <button className="tm-step" title="Older (↑)" onClick={() => step(-1)}>
        ▲
      </button>
      <div
        className="tm-track"
        ref={track}
        onMouseMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          setHover((e.clientY - rect.top) / rect.height);
        }}
        onMouseLeave={() => setHover(null)}
        onClick={() => hovered !== null && onSelect(viewAt(hovered))}
        onWheel={e => {
          wheel.current += e.deltaY;
          if (Math.abs(wheel.current) >= 40) {
            step(wheel.current > 0 ? 1 : -1);
            wheel.current = 0;
          }
        }}
      >
        {lanes.map(({ span, lane }) => (
          <div
            key={`${span.first}-${span.last}-${span.kind}`}
            className={`tm-span tm-span-${span.kind}`}
            style={{
              left: `${2 + 4 * lane}px`,
              top: `${((span.first - 1) / n) * 100}%`,
              height: `${((span.last - span.first + 1) / n) * 100}%`,
            }}
          />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const v = viewAt(i);
          const t = timeline.ticks[v === 'now' ? 'now' : String(v)];
          const y = ((i + 0.5) / n) * 100;
          const distance = hover === null ? Infinity : Math.abs((i + 0.5) / n - hover) * height;
          const magnified = Math.exp(-(distance * distance) / (2 * 18 * 18));
          const cls = t
            ? t.key
              ? 'tm-key'
              : t.support || t.anchor
                ? 'tm-support'
                : t.cycle
                  ? 'tm-cycle'
                  : t.others.length
                    ? 'tm-other'
                    : ''
            : '';
          const base =
            cls === 'tm-key' || cls === 'tm-support' || cls === 'tm-cycle' ? 16 : cls ? 10 : 6;
          return (
            <div
              key={i}
              className={`tm-tick ${cls}${i === indexOf(view) ? ' tm-current' : ''}${v === 'now' ? ' tm-now' : ''}`}
              style={{ top: `${y}%`, width: `${base + 22 * magnified}px` }}
            />
          );
        })}
        {hovered !== null && (
          <div className="tm-label" style={{ top: `${((hovered + 0.5) / n) * 100}%` }}>
            {label(hovered)}
          </div>
        )}
      </div>
      <button className="tm-step" title="Newer (↓)" onClick={() => step(1)}>
        ▼
      </button>
      <button
        className={`tm-now-button${view === 'now' ? ' on' : ''}`}
        title="Working memory now (End)"
        onClick={() => onSelect('now')}
      >
        Now
      </button>
    </div>
  );
}

function App() {
  const [items, setItems] = useState<GoldItemSummary[]>([]);
  const [schema, setSchema] = useState<Schema>({});
  const [item, setItem] = useState<GoldItemView | null>(null);
  const [graph, setGraph] = useState<DatamapGraph | null>(null);
  const [marks, setMarks] = useState<GraphMarks | null>(null);
  const [view, setView] = useState<GoldView>('now');
  const [episodes, setEpisodes] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [smem, setSmem] = useState(true);
  const [hasSmem, setHasSmem] = useState(false);
  const [traceOnly, setTraceOnly] = useState(false);
  const [timeline, setTimeline] = useState<GoldTimeline | null>(null);
  const [decisions, setDecisions] = useState<{ n: number; decisions: Decision[] } | null>(null);
  const [focus, setFocus] = useState<GraphFocus | null>(null);
  const [status, setStatus] = useState<Status>({});
  const [settings, setSettings] = useState<ViewSettings>({ showRuleUsage: false, tidyEdges: true });
  const [prefill, setPrefill] = useState<Record<string, unknown> | null>(null);
  const [prefs, setPrefs] = useState<{ slot: string; prefs: ListedElement[] } | null>(null);
  const [rules, setRules] = useState<RulesResult | null>(null);
  const [datamap, setDatamap] = useState<DatamapResult | null>(null);
  const [replacing, setReplacing] = useState<GoldElementView | null>(null);
  const [recede, setRecede] = useState(0);
  const viewRef = useRef<GoldView>('now');
  const marksRef = useRef<GraphMarks | null>(null);
  marksRef.current = marks;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const m = event.data;
      switch (m?.type) {
        case 'init':
          setItems(m.items);
          setSchema(m.schema);
          setSmem(m.smem);
          break;
        case 'item':
          setItem(m.item);
          setItems(prev =>
            prev.map(i =>
              i.id === m.item.id
                ? {
                    ...i,
                    elements: m.item.gold.filter((g: GoldElementView) => g.kind !== 'anchor')
                      .length,
                    keys: m.item.gold.filter((g: GoldElementView) => g.kind === 'key').length,
                  }
                : i
            )
          );
          break;
        case 'graph':
          setGraph(m.graph);
          setMarks(m.marks);
          if (viewRef.current !== m.view) {
            viewRef.current = m.view;
            setRecede(r => r + 1);
          }
          setView(m.view);
          setEpisodes(m.episodes);
          setCycle(m.cycle);
          setSmem(m.smem);
          setHasSmem(m.hasSmem);
          if (m.focus) {
            setFocus(m.focus);
          }
          break;
        case 'marks':
          setMarks(m.marks);
          break;
        case 'timeline':
          setTimeline(m.timeline);
          break;
        case 'cycle':
          setDecisions({ n: m.n, decisions: m.decisions });
          break;
        case 'prefill':
          setPrefill(m.element);
          break;
        case 'prefs':
          setPrefs({ slot: m.slot, prefs: m.prefs });
          break;
        case 'rules':
          setRules(m.result);
          break;
        case 'datamap':
          setDatamap(m.result);
          break;
        case 'status':
          setStatus(prev =>
            'busy' in m
              ? { ...prev, busy: m.busy }
              : {
                  busy: prev.busy,
                  ...(m.error ? { error: m.error } : {}),
                  ...(m.done ? { done: m.done } : {}),
                }
          );
          break;
        case 'settings':
          setSettings({ showRuleUsage: false, tidyEdges: m.tidyEdges !== false });
          break;
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // A message fades after a while; an error stays until the next one.
  useEffect(() => {
    if (!status.done) {
      return;
    }
    const t = setTimeout(() => setStatus(s => ({ ...s, done: undefined })), 4000);
    return () => clearTimeout(t);
  }, [status.done]);

  const selectView = useCallback((v: GoldView) => post({ type: 'selectView', view: v }), []);

  // ↑/↓ step through the episodes, PageUp/PageDown by ten, Home the oldest, End now.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (!timeline || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      const index = view === 'now' ? timeline.episodes : view - 1;
      const delta = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[e.key];
      let next: number | undefined;
      if (delta !== undefined) {
        next = Math.min(Math.max(index + delta, 0), timeline.episodes);
      } else if (e.key === 'Home') {
        next = 0;
      } else if (e.key === 'End') {
        next = timeline.episodes;
      }
      if (next !== undefined && next !== index) {
        e.preventDefault();
        selectView(next === timeline.episodes ? 'now' : next + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [timeline, view, selectView]);

  const writable = item?.writable === true;
  const rowActions = useCallback(
    (row: GraphRow, mark: RowMark | undefined): RowAction[] => {
      if (!writable || row.synthetic) {
        return [];
      }
      if (!mark || mark.kind === 'anchor') {
        const what = mark ? 'Annotate this anchor' : 'Add to the gold trace';
        return [
          { id: 'add-key', label: '★', title: `${what} as a key element` },
          { id: 'add-support', label: '+', title: `${what} (support)` },
        ];
      }
      return [
        mark.kind === 'key'
          ? { id: 'unkey', label: '☆', title: 'No longer a key element' }
          : { id: 'key', label: '★', title: 'Make it a key element' },
        { id: 'remove', label: '✕', title: 'Remove from the gold trace' },
      ];
    },
    [writable]
  );
  const onRowAction = useCallback(
    (action: string, row: GraphRow) =>
      post({ type: 'rowAction', action, rowId: row.id, ref: marksRef.current?.rows[row.id]?.ref }),
    []
  );
  const onSelectionChange = useCallback(
    (rowId: string | null) => post({ type: 'rowSelected', rowId }),
    []
  );

  // identity → kind, for the lists that offer elements to add
  const goldIds = useMemo(
    () => new Map((item?.gold ?? []).map(g => [g.identity, g.kind] as [string, string])),
    [item]
  );
  const here = timeline?.ticks[view === 'now' ? 'now' : String(view)];
  const facts = useMemo(() => factsOf(item?.gold ?? []), [item]);

  return (
    <FactsContext.Provider value={facts}>
      <div className="gt-app">
        <aside className="gt-drawer">
          <ItemPicker items={items} current={item?.id} />
          {item && (
            <div className="gt-scroll">
              <ItemCard item={item} />
              <Section
                title={`Gold trace (${item.gold.filter(g => g.kind !== 'anchor').length})`}
                extra={
                  <button title="Read everything again" onClick={() => post({ type: 'refresh' })}>
                    ↻
                  </button>
                }
              >
                <GoldList item={item} onEdit={setReplacing} />
              </Section>
              {decisions && (
                <Section title={`Decision log, cycle ${decisions.n}`}>
                  <CycleLog
                    n={decisions.n}
                    decisions={decisions.decisions}
                    goldIds={goldIds}
                    writable={writable}
                  />
                </Section>
              )}
              <Section title="Add an element">
                <AddPanel
                  schema={schema}
                  agent={item.agent}
                  writable={writable}
                  prefill={prefill}
                  replacing={replacing}
                  onDoneReplacing={() => setReplacing(null)}
                  rules={rules}
                  datamap={datamap}
                  prefs={prefs}
                  goldIds={goldIds}
                />
              </Section>
            </div>
          )}
          <div className="gt-status">
            {status.busy && <div className="gt-busy">{status.busy}</div>}
            {status.error && (
              <div
                className="gt-error"
                onClick={() => setStatus(s => ({ ...s, error: undefined }))}
              >
                {status.error} <span className="gt-dim">(click to dismiss)</span>
              </div>
            )}
            {status.done && <div className="gt-done">{status.done}</div>}
          </div>
        </aside>
        <main className="gt-main">
          <header className="gt-header">
            <span className="gt-view">{viewLabel(view, episodes, cycle)}</span>
            {here && here.others.length > 0 && (
              <span className="gt-others">
                also in:{' '}
                {here.others.map(id => (
                  <button
                    key={id}
                    className="gt-link"
                    onClick={() => post({ type: 'selectItem', id })}
                  >
                    {id}
                  </button>
                ))}
              </span>
            )}
            <span className="gt-toggles">
              <label title="Show only the rows of the gold trace and what joins them">
                <input
                  type="checkbox"
                  checked={traceOnly}
                  onChange={e => setTraceOnly(e.target.checked)}
                />{' '}
                trace only
              </label>
              {hasSmem && (
                <label title="Draw semantic memory, with the instances of its long-term identifiers">
                  <input
                    type="checkbox"
                    checked={smem}
                    onChange={e => post({ type: 'setSmem', on: e.target.checked })}
                  />{' '}
                  semantic memory
                </label>
              )}
            </span>
          </header>
          <div className={`gt-canvas tm-recede-${recede % 2}`}>
            {graph ? (
              <ReactFlowProvider>
                <GraphCanvas
                  graph={graph}
                  usage={null}
                  settings={settings}
                  marks={marks}
                  traceOnly={traceOnly}
                  rowActions={rowActions}
                  onRowAction={onRowAction}
                  focus={focus}
                  onSelectionChange={onSelectionChange}
                />
              </ReactFlowProvider>
            ) : (
              <div className="empty">{status.busy ?? 'Pick an item.'}</div>
            )}
          </div>
        </main>
        {timeline && timeline.episodes > 0 && (
          <EpisodeBar timeline={timeline} view={view} onSelect={selectView} />
        )}
      </div>
    </FactsContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
