/**
 * Pure (no `vscode` import) model of a live Soar working-memory snapshot and the
 * parser for the SML `<wme>` elements returned by `print --internal` with
 * `output="structured"`.
 */

export type WmeValueType = 'id' | 'int' | 'float' | 'string';

export interface Wme {
  /** Kernel timetag; unique per WME while it lives in working memory. */
  timetag: number;
  /** Source identifier, e.g. `S1`. */
  id: string;
  /** Attribute name without the `^`. */
  attr: string;
  /** Value text; an identifier when `valtype === 'id'`. */
  value: string;
  valtype: WmeValueType;
  /** Preference marker of an acceptable-preference WME (`+`): a proposed operator. */
  preference?: string;
}

export interface WorkingMemorySnapshot {
  agent: string;
  /** Goal stack, top state first (`S1`, `S2`, …). */
  states: string[];
  wmes: Wme[];
  /**
   * Identifiers to start the graph from. Set for print-based views (`print <o> -d 3`),
   * where the goal-stack states are not part of the result; defaults to `states`.
   */
  rootIds?: string[];
  /** Adapter stop counter; changes exactly when the agent has run since the previous snapshot. */
  stopSeq?: number;
  /** Changes when the agent is re-initialized (`init-soar`): timetags, ids and baselines are void. */
  epoch?: number;
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function normalizeType(raw: string | undefined): WmeValueType {
  switch (raw) {
    case 'id':
    case 'int':
    case 'float':
      return raw;
    default:
      return 'string';
  }
}

/** Extracts every `<wme …/>` (or `<wme …></wme>`) element; WMEs without a timetag are skipped. */
export function parseWmesFromXml(xml: string): Wme[] {
  const wmes: Wme[] = [];
  const elementRegex = /<wme\s([^>]*?)\/?>/g;
  let element: RegExpExecArray | null;
  while ((element = elementRegex.exec(xml)) !== null) {
    const attrs: Record<string, string> = {};
    const attrRegex = /([\w-]+)="([^"]*)"/g;
    let attr: RegExpExecArray | null;
    while ((attr = attrRegex.exec(element[1])) !== null) {
      attrs[attr[1]] = decodeXml(attr[2]);
    }
    const timetag = Number(attrs.tag);
    if (!Number.isInteger(timetag) || attrs.id === undefined || attrs.attr === undefined) {
      continue;
    }
    wmes.push({
      timetag,
      id: attrs.id,
      attr: attrs.attr,
      value: attrs.value ?? '',
      valtype: normalizeType(attrs.valtype),
      ...(attrs.preference ? { preference: attrs.preference } : {}),
    });
  }
  return wmes;
}

/** Merge WME lists (e.g. one print per state), de-duplicating by timetag. */
export function mergeWmes(...lists: Wme[][]): Wme[] {
  const byTag = new Map<number, Wme>();
  for (const list of lists) {
    for (const wme of list) {
      byTag.set(wme.timetag, wme);
    }
  }
  return [...byTag.values()].sort((a, b) => a.timetag - b.timetag);
}

/**
 * Turns a user-supplied `print …` command into one that returns timetagged WMEs
 * (`--internal`). Only `print` is accepted: views are read-only and must not be able to
 * run arbitrary CLI commands. Throws on anything else.
 */
export function normalizePrintLine(line: string): string {
  const trimmed = line.trim();
  if (/[\r\n;]/.test(trimmed)) {
    throw new Error('A working memory view must be a single print command.');
  }
  const match = /^print(\s+.*)?$/i.exec(trimmed);
  if (!match) {
    throw new Error(`Working memory views only support "print" commands (got "${trimmed}").`);
  }
  const rest = (match[1] ?? '').trim();
  if (/(^|\s)(-i|--internal)(\s|$)/.test(rest)) {
    return `print ${rest}`;
  }
  return `print --internal ${rest}`.trim();
}

/**
 * Identifiers no other identifier points at (ignoring self-references): the tops of the
 * printed forest. Falls back to the first WME's source for fully cyclic results.
 */
export function findRootIds(wmes: Wme[]): string[] {
  const referenced = new Set<string>();
  for (const wme of wmes) {
    if (wme.valtype === 'id' && wme.value !== wme.id) {
      referenced.add(wme.value);
    }
  }
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const wme of wmes) {
    if (!seen.has(wme.id)) {
      seen.add(wme.id);
      if (!referenced.has(wme.id)) {
        roots.push(wme.id);
      }
    }
  }
  if (roots.length === 0 && wmes.length > 0) {
    roots.push(wmes[0].id);
  }
  return roots;
}

/**
 * Identity of a WME across cycles: `<id>::<attr>::<value>`, plus ` +` for the acceptable
 * (proposal) twin of an `^operator` WME. Deliberately not the timetag, so a WME that is
 * retracted and re-created with the same content within one cycle is not reported as a change.
 */
export function wmeRowId(wme: Pick<Wme, 'id' | 'attr' | 'value' | 'preference'>): string {
  const suffix = wme.preference ? ` ${wme.preference}` : '';
  return `${wme.id}::${wme.attr}::${wme.value}${suffix}`;
}

export interface WmeDiff {
  /** Current WMEs plus the retracted ones (so the view can still show them in red). */
  wmes: Wme[];
  added: Set<string>;
  removed: Set<string>;
}

/** Compares two snapshots' WMEs by content (`wmeRowId`). */
export function diffWmes(previous: readonly Wme[], current: readonly Wme[]): WmeDiff {
  const prevIds = new Map(previous.map(w => [wmeRowId(w), w]));
  const currIds = new Set(current.map(wmeRowId));
  const added = new Set<string>();
  for (const id of currIds) {
    if (!prevIds.has(id)) {
      added.add(id);
    }
  }
  const removed = new Set<string>();
  const gone: Wme[] = [];
  for (const [id, wme] of prevIds) {
    if (!currIds.has(id)) {
      removed.add(id);
      gone.push(wme);
    }
  }
  return { wmes: [...current, ...gone], added, removed };
}
