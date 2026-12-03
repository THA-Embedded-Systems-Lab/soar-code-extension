import * as assert from 'assert';
import {
  buildExplainOperatorLine,
  SOAR_MCP_TOOL_NAMES,
  SOAR_MCP_TOOLS,
} from '../../../src/mcp/soarMcpTools.js';

suite('explain operator tool window', () => {
  test('the schema offers last, start and stop, and no default for last', () => {
    const tool = SOAR_MCP_TOOLS.find(t => t.name === SOAR_MCP_TOOL_NAMES.cliExplainOperator);
    const schema = tool?.inputSchema as unknown as {
      required?: string[];
      properties: Record<string, { type?: string; default?: number; minimum?: number }>;
    };
    assert.deepStrictEqual(schema.required, ['operatorName']);
    // a default would be sent as --last, which lifts the kernel's size limit
    assert.strictEqual(schema.properties.last.default, undefined);
    for (const field of ['last', 'start', 'stop']) {
      assert.strictEqual(schema.properties[field].type, 'integer');
      assert.strictEqual(schema.properties[field].minimum, 0);
    }
    assert.match(tool?.description ?? '', /40000 characters/);
  });

  test('without a window the kernel default applies', () => {
    assert.strictEqual(buildExplainOperatorLine('move-north'), 'explain operator move-north');
    assert.strictEqual(
      buildExplainOperatorLine('move-north', { json: true }),
      'explain operator move-north --json'
    );
  });

  test('the window becomes --last, --start and --stop', () => {
    assert.strictEqual(
      buildExplainOperatorLine('fill', { json: true, last: 0, start: 10, stop: 19 }),
      'explain operator fill --json --last 0 --start 10 --stop 19'
    );
    assert.strictEqual(
      buildExplainOperatorLine('fill', { stop: 148 }),
      'explain operator fill --stop 148'
    );
  });

  test('a window value that is not a non-negative integer is refused', () => {
    for (const bad of [-1, 2.5, '10', true]) {
      assert.throws(
        () => buildExplainOperatorLine('fill', { last: bad }),
        /last must be a non-negative integer/
      );
    }
    assert.throws(() => buildExplainOperatorLine('fill', { stop: -3 }), /stop must be/);
  });
});
