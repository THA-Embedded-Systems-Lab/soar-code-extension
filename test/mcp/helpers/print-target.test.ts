import * as assert from 'assert';
import { buildPrintLine, SOAR_MCP_TOOL_NAMES, SOAR_MCP_TOOLS } from '../../../src/mcp/soarMcpTools.js';

suite('print tool target', () => {
  test('the schema requires a target and names its default', () => {
    const tool = SOAR_MCP_TOOLS.find((t) => t.name === SOAR_MCP_TOOL_NAMES.cliPrint);
    const schema = tool?.inputSchema as unknown as { required?: string[]; properties: { target: { default?: string } } };
    assert.deepStrictEqual(schema.required, ['target']);
    assert.strictEqual(schema.properties.target.default, '<s>');
  });

  test('without a target it prints the current state', () => {
    assert.strictEqual(buildPrintLine(), 'print <s>');
    assert.strictEqual(buildPrintLine('  '), 'print <s>');
    assert.strictEqual(buildPrintLine(undefined, '--depth 2'), 'print --depth 2 <s>');
    assert.strictEqual(buildPrintLine('', '--tree'), 'print --tree <s>');
  });

  test('a given target is kept', () => {
    assert.strictEqual(buildPrintLine('S1', '--depth 2'), 'print --depth 2 S1');
    assert.strictEqual(buildPrintLine('(S1 ^operator)'), 'print (S1 ^operator)');
    assert.strictEqual(buildPrintLine('my*rule'), 'print my*rule');
  });

  test('flags that refuse a target do not get one', () => {
    for (const flags of ['--stack', '-s', '--all', '-a', '--chunks', '--rl', '--user', '--gds', '--stack --operators', '-s -S']) {
      assert.strictEqual(buildPrintLine(undefined, flags), `print ${flags}`);
      assert.strictEqual(buildPrintLine('S1', flags), `print ${flags}`);
    }
  });

  test('flags that look alike still get a target', () => {
    assert.strictEqual(buildPrintLine(undefined, '--states-of'), 'print --states-of <s>');
    assert.strictEqual(buildPrintLine(undefined, '--depth 2 --internal'), 'print --depth 2 --internal <s>');
  });
});
