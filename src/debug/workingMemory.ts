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
}

export interface WorkingMemorySnapshot {
  agent: string;
  /** Goal stack, top state first (`S1`, `S2`, …). */
  states: string[];
  wmes: Wme[];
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
