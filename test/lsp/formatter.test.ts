import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { computeEdits, computeLineIndent } from '../../src/server/soarFormatter.js';

/** Apply the edits the way an LSP client does (last first, so line numbers stay valid). */
function format(text: string): string {
  const lines = text.split('\n');
  for (const c of computeEdits(text).reverse()) {
    lines[c.line] = lines[c.line].slice(0, c.from) + c.newText + lines[c.line].slice(c.to);
  }
  return lines.join('\n');
}

const agents = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../legacy-agents/Agents'
);

function soarFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? soarFiles(p) : p.endsWith('.soar') ? [p] : [];
  });
}

suite('Soar formatter', () => {
  const cases: Record<string, [string, string]> = {
    'aligns ^ under the first attribute of a condition': [
      `sp {a
(state <s> ^name foo
^io <io>
   -^bad true)
-->
(<s> ^x 1)
}`,
      `sp {a
   (state <s> ^name foo
              ^io <io>
             -^bad true)
-->
   (<s> ^x 1)
}`,
    ],
    'no ^ on the opening line: first attribute sets the column': [
      `sp {a
(state <s>
^name foo
    ^io <io>)
-->
}`,
      `sp {a
   (state <s>
      ^name foo
      ^io <io>)
-->
}`,
    ],
    'keeps production indentation relative to its own sp': [
      `  sp {a
      (state <s> ^x 1)
  -->
      (<s> ^y 2)
      }`,
      `  sp {a
     (state <s> ^x 1)
  -->
     (<s> ^y 2)
  }`,
    ],
    'negated condition keeps its bracket on the body column': [
      `sp {a
(state <s> ^x 1)
   -(<s> ^y 2)
-->
}`,
      `sp {a
   (state <s> ^x 1)
  -(<s> ^y 2)
-->
}`,
    ],
    'comments and blank lines are untouched': [
      `sp {a
      # keep me
(state <s> ^x 1)

-->
}`,
      `sp {a
      # keep me
   (state <s> ^x 1)

-->
}`,
    ],
    'multi-line strings are untouched': [
      `sp {a
(state <s> ^x |two
   lines|
^y 1)
-->
}`,
      `sp {a
   (state <s> ^x |two
   lines|
              ^y 1)
-->
}`,
    ],
    'exactly one space before a second ^attr on the same line': [
      `sp {a
   (state <s> ^operator.name init)
-->
   (<s> ^name water-jug   ^jug <i> <j>	^desired.jug <k>)
   (<o> ^name x   -^bad true  ^f (+ 1 2)   ^g 3)}`,
      `sp {a
   (state <s> ^operator.name init)
-->
   (<s> ^name water-jug ^jug <i> <j> ^desired.jug <k>)
   (<o> ^name x -^bad true ^f (+ 1 2) ^g 3)}`,
    ],
    'spacing inside values and attribute-less conditions is left alone': [
      `sp {a
   (state <s> ^x { <> 1   <> 2 }  ^y << a   b >>  ^z  <z>)
   (<s>   ^q 1)
-->
}`,
      `sp {a
   (state <s> ^x { <> 1   <> 2 } ^y << a   b >> ^z  <z>)
   (<s>   ^q 1)
-->
}`,
    ],
    'alignment column follows a respaced line': [
      `sp {a
   (state <s> ^x 1   ^y (<t> ^u 1)
^z 2)
-->
}`,
      `sp {a
   (state <s> ^x 1 ^y (<t> ^u 1)
              ^z 2)
-->
}`,
    ],
    'tabs become spaces': [
      'sp {a\n\t(state <s> ^x 1)\n-->\n}',
      'sp {a\n   (state <s> ^x 1)\n-->\n}',
    ],
    'top-level commands and broken input are left alone': [
      'source foo.soar\n   pushd bar\nsp {unterminated\n(state <s> ^x |oops\n',
      'source foo.soar\n   pushd bar\nsp {unterminated\n(state <s> ^x |oops\n',
    ],
  };

  for (const [name, [input, expected]] of Object.entries(cases)) {
    test(name, () => {
      assert.strictEqual(format(input), expected);
      assert.strictEqual(format(expected), expected, 'not idempotent');
    });
  }

  test('on type: a new blank line aligns under the first ^', () => {
    const text = 'sp {a\n   (state <s> ^name foo\n\n   )\n-->\n}';
    const c = computeLineIndent(text, 2);
    assert.deepStrictEqual([c?.from, c?.to, c?.newText], [0, 0, ' '.repeat(14)]);
  });

  test('on type: nothing to do when the indent is already right', () => {
    const text = 'sp {a\n   (state <s> ^name foo\n              \n   )\n-->\n}';
    assert.strictEqual(computeLineIndent(text, 2), undefined);
  });

  test('on type: a blank line outside any condition is left alone', () => {
    assert.strictEqual(computeLineIndent('source x.soar\n\n', 1), undefined);
  });

  test('legacy agents: formatting is idempotent, only touches whitespace, never throws', function () {
    this.timeout(60000);
    const files = soarFiles(agents);
    assert.ok(files.length > 100, 'legacy agents submodule missing');
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      const once = format(text);
      assert.strictEqual(once.replace(/\s+/g, ' '), text.replace(/\s+/g, ' '), file);
      assert.strictEqual(format(once), once, `not idempotent: ${file}`);
    }
  });
});
