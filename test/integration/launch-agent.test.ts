import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Starts an agent from launch configurations through VS Code itself, so variables in the
 * configuration are expanded for real. The Soar CLI is a fake that records its arguments and
 * answers the SML calls the debug adapter makes.
 */
const FAKE_SOAR = `#!/usr/bin/env node
import fs from 'node:fs';
import net from 'node:net';
const args = process.argv.slice(2);
fs.writeFileSync(new URL('args.json', import.meta.url), JSON.stringify(args));
const replies = {
  version: '<result output="raw">fake</result>',
  get_agent_list: '<result output="structured"><name>soar</name></result>',
};
const server = net.createServer(socket => {
  let buffer = Buffer.alloc(0);
  socket.on('error', () => {});
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4 && buffer.length >= buffer.readUInt32BE(0) + 4) {
      const end = buffer.readUInt32BE(0) + 4;
      const xml = buffer.subarray(4, end).toString('utf8');
      buffer = buffer.subarray(end);
      const id = /\\bid="(\\d+)"/.exec(xml)?.[1] ?? '0';
      const name = /<command name="([^"]+)"/.exec(xml)?.[1];
      const body = replies[name] ?? '<result output="raw">(S1 ^superstate nil)</result>';
      const payload = Buffer.from(
        '<sml doctype="response" id="' + id + '" ack="' + id + '">' + body + '</sml>'
      );
      const length = Buffer.alloc(4);
      length.writeUInt32BE(payload.length, 0);
      socket.write(Buffer.concat([length, payload]));
    }
  });
});
server.listen(Number(args[args.indexOf('-p') + 1]), '127.0.0.1', () => {
  process.stdout.write('Total: 15 productions sourced.\\nsoar % ');
});
`;

const executableSetting = `executablePath.${
  process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux'
}`;

suite('Starting an agent from a launch configuration', function () {
  let dir: string;
  let soarExecutable: string;
  let folder: vscode.WorkspaceFolder;
  let loader: string;

  suiteSetup(async function () {
    if (process.platform === 'win32') {
      this.skip(); // a script cannot be spawned as an executable
    }
    folder = vscode.workspace.workspaceFolders![0];
    loader = path.join(folder.uri.fsPath, 'BW-Hierarchical.soar');
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fake-soar-')));
    soarExecutable = path.join(dir, 'fake-soar.mjs');
    fs.writeFileSync(soarExecutable, FAKE_SOAR, { mode: 0o755 });
    await vscode.extensions.getExtension('tha-embedded-systems-lab.soar-dev-tools')!.activate();
    await vscode.workspace
      .getConfiguration('soar-dev-tools')
      .update(executableSetting, soarExecutable, vscode.ConfigurationTarget.Workspace);
  });

  suiteTeardown(async () => {
    if (dir) {
      await vscode.workspace
        .getConfiguration('soar-dev-tools')
        .update(executableSetting, undefined, vscode.ConfigurationTarget.Workspace);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  /** Start debugging, wait for the session, stop it, and return the file Soar was told to source. */
  async function sourcedFile(start: () => Thenable<unknown>): Promise<string> {
    const argsFile = path.join(dir, 'args.json');
    fs.rmSync(argsFile, { force: true });
    const started = new Promise<vscode.DebugSession>(resolve => {
      const listener = vscode.debug.onDidStartDebugSession(session => {
        listener.dispose();
        resolve(session);
      });
    });
    await start();
    const session = await started;
    assert.strictEqual(session.type, 'soar-sml');

    const ended = new Promise<void>(resolve => {
      const listener = vscode.debug.onDidTerminateDebugSession(() => {
        listener.dispose();
        resolve();
      });
    });
    await vscode.debug.stopDebugging(session);
    await ended;

    const args: string[] = JSON.parse(fs.readFileSync(argsFile, 'utf8'));
    return JSON.parse(args[args.indexOf('-s') + 1]); // quoted for Soar's tokenizer
  }

  test('expands ${workspaceFolder} in sourceFile', async () => {
    const file = await sourcedFile(() =>
      vscode.debug.startDebugging(folder, {
        type: 'soar-sml',
        request: 'launch',
        name: 'workspaceFolder',
        sourceFile: '${workspaceFolder}/BW-Hierarchical.soar',
      })
    );
    assert.strictEqual(file, loader);
  });

  test('the "Start Active Project" configuration sources the active project', async () => {
    const { debuggers } = vscode.extensions.getExtension('tha-embedded-systems-lab.soar-dev-tools')!
      .packageJSON.contributes;
    const config = debuggers[0].initialConfigurations[0];
    assert.strictEqual(config.name, 'Soar: Start Active Project');

    const file = await sourcedFile(() => vscode.debug.startDebugging(folder, config));
    assert.strictEqual(file, loader);
  });

  test('F5 without a launch.json starts the active project', async () => {
    assert.ok(!fs.existsSync(path.join(folder.uri.fsPath, '.vscode', 'launch.json')));
    await vscode.window.showTextDocument(vscode.Uri.file(loader));
    const file = await sourcedFile(() =>
      vscode.commands.executeCommand('workbench.action.debug.start')
    );
    assert.strictEqual(file, loader);
  });
});
