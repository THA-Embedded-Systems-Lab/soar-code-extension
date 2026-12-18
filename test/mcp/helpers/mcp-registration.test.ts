import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findOutdatedMcpEntries, registerForClaudeCode } from '../../../src/mcp/mcpRegistration.js';

suite('MCP registration', () => {
  const extensionId = 'Publisher.soar-dev-tools';
  let workspace: string;
  let extensions: string;

  const script = (version: string) =>
    path.join(extensions, `publisher.soar-dev-tools-${version}`, 'dist', 'mcpServer.js');
  const current = () => path.join(extensions, 'publisher.soar-dev-tools-0.10.0');
  const write = (file: string, config: unknown) => {
    fs.mkdirSync(path.dirname(path.join(workspace, file)), { recursive: true });
    fs.writeFileSync(path.join(workspace, file), JSON.stringify(config));
  };
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(workspace, file), 'utf-8'));
  const soarEntry = (args: string[]) => ({ soar: { command: 'node', args } });

  setup(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'soar-mcp-reg-'));
    extensions = fs.mkdtempSync(path.join(os.tmpdir(), 'soar-mcp-ext-'));
  });

  teardown(() => {
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(extensions, { recursive: true, force: true });
  });

  test('flags an older install in .mcp.json and any install entry in .vscode/mcp.json', () => {
    write('.mcp.json', { mcpServers: soarEntry([script('0.9.0')]) });
    write('.vscode/mcp.json', { servers: soarEntry([script('0.10.0')]) });

    const entries = findOutdatedMcpEntries(workspace, current(), extensionId);

    assert.deepStrictEqual(
      entries.map(entry => [entry.file, entry.installFolder]),
      [
        ['.mcp.json', 'publisher.soar-dev-tools-0.9.0'],
        [path.join('.vscode', 'mcp.json'), 'publisher.soar-dev-tools-0.10.0'],
      ]
    );
  });

  test('leaves the current install, development builds and other servers alone', () => {
    write('.mcp.json', {
      mcpServers: {
        ...soarEntry([script('0.10.0')]),
        other: { command: 'node', args: [script('0.1.0')] },
      },
    });
    write('.vscode/mcp.json', { servers: soarEntry(['${workspaceFolder}/dist/mcpServer.js']) });

    assert.deepStrictEqual(findOutdatedMcpEntries(workspace, current(), extensionId), []);
  });

  test('setup points .mcp.json at this install and removes the old VS Code entry', () => {
    write('.mcp.json', {
      mcpServers: { ...soarEntry([script('0.9.0')]), other: { command: 'x' } },
    });
    write('.vscode/mcp.json', {
      servers: { ...soarEntry([script('0.9.0')]), other: { command: 'y' } },
    });

    registerForClaudeCode(workspace, current(), extensionId);

    assert.deepStrictEqual(read('.mcp.json').mcpServers.soar.args, [script('0.10.0')]);
    assert.deepStrictEqual(read('.mcp.json').mcpServers.other, { command: 'x' });
    assert.deepStrictEqual(read('.vscode/mcp.json').servers, { other: { command: 'y' } });
    assert.deepStrictEqual(findOutdatedMcpEntries(workspace, current(), extensionId), []);
  });

  test('setup refuses to overwrite an unparsable .mcp.json', () => {
    fs.writeFileSync(path.join(workspace, '.mcp.json'), '{ broken');

    assert.throws(() => registerForClaudeCode(workspace, current(), extensionId), /not valid JSON/);
    assert.strictEqual(fs.readFileSync(path.join(workspace, '.mcp.json'), 'utf-8'), '{ broken');
  });
});
