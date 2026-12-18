/**
 * Soar indentation formatter (pure, no `vscode` import — runs in the language server).
 *
 * Only whitespace is ever changed (leading indentation, and the gap before a second `^attr` on the
 * same line, which becomes a single space), which Soar ignores, so formatting can never alter a
 * production's meaning. Convention (VisualSoar / Soar manual):
 *
 *     sp {name
 *        (state <s> ^name foo ^type bar
 *                   ^io <io>)        <- `^` aligned with the first `^` of the condition
 *     -->
 *        (<s> ^operator <o> +)
 *     }
 *
 * Production body lines are indented 3 columns from the `sp`, `-->` and the closing `}` sit at the
 * `sp`'s own indentation. Lines in anything but a plain condition/action (nested `{ }`, `<< >>`,
 * function calls, negated `-{ }` groups, comments, multi-line strings) are left untouched.
 */

import {
  soarLexer,
  Sp,
  Gp,
  LCurly,
  RCurly,
  LParen,
  RParen,
  Caret,
  Minus,
  Arrow,
  DisjOpen,
  DisjClose,
} from './soarLexer.js';
import type { IToken } from 'chevrotain';

const BODY_INDENT = 3;

/** Replace columns [from, to) of `line` (0-based) with `newText` (only spaces). */
export interface FormatEdit {
  line: number;
  from: number;
  to: number;
  newText: string;
}

const edit = (line: number, from: number, to: number, spaces: number): FormatEdit => ({
  line,
  from,
  to,
  newText: ' '.repeat(spaces),
});

type FrameKind = 'prod' | 'group' | 'cond' | 'other';
type Opener = 'curly' | 'paren' | 'disj';

interface Frame {
  kind: FrameKind;
  opener: Opener;
  /** Indentation of the line the production started on (kind 'prod'). */
  base: number;
  /** Column of the opening token after formatting. */
  col: number;
  /** Column of the first `^` in a condition/action after formatting. */
  align?: number;
}

const CLOSERS: Record<string, Opener> = {
  [RCurly.name]: 'curly',
  [RParen.name]: 'paren',
  [DisjClose.name]: 'disj',
};

/** Edits needed to bring `text` to the convention (no-ops dropped). */
export function computeEdits(text: string): FormatEdit[] {
  const lines = text.split(/\r\n|\r|\n/);
  return scan(text).filter(c => lines[c.line].slice(c.from, c.to) !== c.newText);
}

/** Desired indentation of every line that starts with a token we know how to place, and gaps. */
function scan(text: string): FormatEdit[] {
  const { tokens, errors } = soarLexer.tokenize(text);
  if (errors.length > 0) {
    return [];
  }
  const lines = text.split(/\r\n|\r|\n/);
  const stack: Frame[] = [];
  const shifts = new Map<number, number>(); // line -> (new indent - old indent)
  const changes: FormatEdit[] = [];
  let lastEndLine = 0;

  const adjacent = (a: IToken, b: IToken | undefined): b is IToken =>
    b !== undefined && b.startLine === a.endLine && b.startOffset === a.endOffset! + 1;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    const line = t.startLine! - 1;
    const oldIndent = t.startColumn! - 1;
    const top = stack[stack.length - 1];

    const firstOnLine = t.startLine! > lastEndLine && lines[line].slice(0, oldIndent).trim() === '';
    lastEndLine = t.endLine ?? t.startLine!;

    if (firstOnLine && top) {
      const indent = desiredIndent(t, next, top, adjacent(t, next));
      if (indent !== undefined) {
        shifts.set(line, indent - oldIndent);
        changes.push(edit(line, 0, oldIndent, indent));
      }
    }

    // A second `^attr` / `-^attr` on a line follows the previous one after exactly one space.
    const prev = tokens[i - 1];
    const isMinusAttr = t.tokenType === Minus && next?.tokenType === Caret && adjacent(t, next);
    const isAttr =
      (t.tokenType === Caret && !(prev?.tokenType === Minus && adjacent(prev, t))) || isMinusAttr;
    if (!firstOnLine && isAttr && top?.kind === 'cond' && top.align !== undefined) {
      changes.push(edit(line, prev.endColumn!, oldIndent, 1));
      shifts.set(line, (shifts.get(line) ?? 0) + prev.endColumn! + 1 - oldIndent);
    }

    const col = t.startColumn! - 1 + (shifts.get(line) ?? 0);
    const tokenName = t.tokenType.name;

    if ((t.tokenType === Sp || t.tokenType === Gp) && next?.tokenType === LCurly) {
      stack.length = 0; // a new production always starts at top level, even after a broken one
    }

    if (t.tokenType === LCurly) {
      let kind: FrameKind = 'other';
      if (stack.length === 0 && (prev?.tokenType === Sp || prev?.tokenType === Gp)) {
        kind = 'prod';
      } else if (top?.kind === 'prod') {
        kind = 'group';
      }
      const base = kind === 'prod' ? lines[prev.startLine! - 1].search(/\S/) : 0;
      stack.push({ kind, opener: 'curly', base, col });
    } else if (t.tokenType === LParen) {
      const kind: FrameKind = top?.kind === 'prod' || top?.kind === 'group' ? 'cond' : 'other';
      stack.push({ kind, opener: 'paren', base: 0, col });
    } else if (t.tokenType === DisjOpen) {
      stack.push({ kind: 'other', opener: 'disj', base: 0, col });
    } else if (tokenName in CLOSERS) {
      if (top?.opener !== CLOSERS[tokenName]) {
        // Mismatched closer (e.g. Tcl braces we don't model): stop rather than guess.
        stack.length = 0;
      } else {
        stack.pop();
      }
    } else if (t.tokenType === Caret && top?.kind === 'cond' && top.align === undefined) {
      top.align = col;
    }
  }
  return changes;
}

/** Indent for a line whose first token is `t`, given the innermost open frame; undefined = leave. */
function desiredIndent(
  t: IToken,
  next: IToken | undefined,
  top: Frame,
  nextAdjacent: boolean
): number | undefined {
  if (top.kind === 'prod') {
    if (t.tokenType === Arrow || t.tokenType === RCurly) {
      return top.base;
    }
    // `-(…)` / `-{…}`: keep the bracket (not the minus) on the body column.
    const negated =
      t.tokenType === Minus &&
      nextAdjacent &&
      (next?.tokenType === LParen || next?.tokenType === LCurly);
    return top.base + BODY_INDENT - (negated ? 1 : 0);
  }
  if (top.kind === 'cond') {
    const minus = t.tokenType === Minus && nextAdjacent && next?.tokenType === Caret ? 1 : 0;
    if (t.tokenType === Caret || minus) {
      // No `^` on the `(` line: this attribute sets the alignment column for the rest.
      return (top.align ?? top.col + BODY_INDENT) - minus;
    }
  }
  return undefined;
}

/**
 * Indentation for one line, also when it is still blank (the line just created by pressing
 * Enter): a blank line is treated as if an attribute started it.
 */
export function computeLineIndent(text: string, line: number): FormatEdit | undefined {
  const lines = text.split(/\r\n|\r|\n/);
  const current = lines[line];
  if (current === undefined) {
    return undefined;
  }
  const blank = current.trim() === '';
  if (blank) {
    lines[line] = '^';
  }
  const placed = scan(lines.join('\n')).find(c => c.line === line && c.from === 0);
  if (!placed) {
    return undefined;
  }
  const change = blank ? { ...placed, to: current.length } : placed;
  return current.slice(change.from, change.to) === change.newText ? undefined : change;
}
