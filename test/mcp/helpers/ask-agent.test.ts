import * as assert from 'assert';
import {
  asAskAgentResult,
  buildAskAgentLine,
  cliWords,
  SOAR_MCP_TOOL_NAMES,
  SOAR_MCP_TOOLS,
} from '../../../src/mcp/soarMcpTools.js';

suite('ask_agent tool', () => {
  test('it takes only the question and is read-only', () => {
    const tool = SOAR_MCP_TOOLS.find(t => t.name === SOAR_MCP_TOOL_NAMES.askAgent);
    assert.ok(tool);
    assert.strictEqual(tool.name, 'ask_agent');
    const schema = tool.inputSchema as unknown as {
      required?: string[];
      properties: Record<string, unknown>;
    };
    assert.deepStrictEqual(schema.required, ['question']);
    assert.deepStrictEqual(Object.keys(schema.properties), ['question']);
    assert.match(tool.description, /^Answers a question about the Soar agent's current state/);
    assert.match(tool.description, /do not rephrase or translate it/);
  });

  test('the question goes to explain question word for word, in any language', () => {
    assert.strictEqual(
      buildAskAgentLine('Wie viel Wasser ist in den Krügen?'),
      'explain question --json Wie viel Wasser ist in den Krügen?'
    );
  });

  test("what the CLI's tokenizer would read otherwise becomes a space, and no word is an option", () => {
    assert.strictEqual(cliWords('What\'s {in} the "jug"; --now?'), "What's in the jug now?");
    assert.strictEqual(cliWords('a|b#c\\d\ne\rf'), 'a b c d e f');
    assert.throws(() => buildAskAgentLine(' -- ; '), /must contain words/);
  });

  test('the kernel JSON is the text, unchanged, and the structured content', () => {
    const output = '{"decision_log":true,"mappings":[],"question":"q","results":[{"p":1.0}]}\n';
    const result = asAskAgentResult(output);
    assert.strictEqual(result.isError, false);
    assert.strictEqual(result.content[0].text, output.trim());
    assert.deepStrictEqual(result.structuredContent, JSON.parse(output));
  });

  test('an output that is not a JSON object is an error', () => {
    assert.throws(() => asAskAgentResult('No datamap is stored for this agent.'), /no JSON/);
    assert.throws(() => asAskAgentResult('[1, 2]'), /no JSON object/);
  });
});
