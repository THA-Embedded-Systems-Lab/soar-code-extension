import * as assert from 'assert';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { AgentLog } from '../../src/debug/agentLog.js';
import { parsePrintEvent } from '../../src/debug/soarSmlDebugAdapter.js';
import {
  buildSoarArgs,
  chooseSoarPort,
  launchSoarProcess,
  platformSettingSuffix,
  quoteSoarWord,
  waitForPort,
} from '../../src/debug/soarProcessLauncher.js';

suite('soarProcessLauncher', () => {
  test('builds default args', () => {
    assert.deepStrictEqual(
      buildSoarArgs({ executable: 'soar', sourceFile: '/a/b/_firstload.soar' }),
      ['-l', '-n', '-p', '12121', '-s', '"/a/b/_firstload.soar"']
    );
  });

  test('quotes the source file for the Soar command line (spaces, backslashes, quotes)', () => {
    // The CLI runs `source <file>` unquoted, so the path must already be one Soar word.
    assert.strictEqual(
      quoteSoarWord('/home/u/Soar Projects/a.soar'),
      '"/home/u/Soar Projects/a.soar"'
    );
    assert.strictEqual(
      quoteSoarWord('C:\\Users\\Jo Doe\\a.soar'),
      '"C:\\\\Users\\\\Jo Doe\\\\a.soar"'
    );
    assert.strictEqual(quoteSoarWord('/x/say "hi".soar'), '"/x/say \\"hi\\".soar"');
  });

  test('honors listen=false, port and extra args', () => {
    const args = buildSoarArgs({
      executable: 'soar',
      sourceFile: '/x.soar',
      listen: false,
      port: 4000,
      extraArgs: ['-q'],
    });
    assert.deepStrictEqual(args, ['-n', '-p', '4000', '-s', '"/x.soar"', '-q']);
  });

  test('rejects relative source file and bad port', () => {
    assert.throws(() => buildSoarArgs({ executable: 'soar', sourceFile: 'rel.soar' }));
    assert.throws(() => buildSoarArgs({ executable: 'soar', sourceFile: '/x.soar', port: 70000 }));
  });

  test('platform suffix', () => {
    assert.strictEqual(platformSettingSuffix('darwin'), 'macos');
    assert.strictEqual(platformSettingSuffix('win32'), 'windows');
    assert.strictEqual(platformSettingSuffix('linux'), 'linux');
  });

  test('waitForPort resolves when listener appears, rejects on timeout', async () => {
    const server = net.createServer().listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    const port = (server.address() as net.AddressInfo).port;
    await waitForPort('127.0.0.1', port, 1000);
    await new Promise(r => server.close(r));
    await assert.rejects(waitForPort('127.0.0.1', port, 300));
  });

  test('chooseSoarPort never hands out a port another agent listens on', async () => {
    const other = net.createServer().listen(0, '127.0.0.1');
    await new Promise(r => other.once('listening', r));
    const taken = (other.address() as net.AddressInfo).port;
    try {
      const free = await chooseSoarPort(undefined, taken);
      assert.notStrictEqual(free, taken);
      assert.strictEqual(await chooseSoarPort(free), free);
      await assert.rejects(chooseSoarPort(taken), /already in use/);
    } finally {
      await new Promise(r => other.close(r));
    }
    assert.strictEqual(await chooseSoarPort(undefined, taken), taken);
  });

  test('launchSoarProcess resolves after the CLI prompt and exposes startup output', async function () {
    if (process.platform === 'win32') {
      this.skip();
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-soar-'));
    const port = await new Promise<number>(resolve => {
      const probe = net.createServer().listen(0, '127.0.0.1', () => {
        const p = (probe.address() as net.AddressInfo).port;
        probe.close(() => resolve(p));
      });
    });
    const exe = path.join(dir, 'fake-soar.mjs');
    fs.writeFileSync(
      exe,
      `#!/usr/bin/env node
import net from 'net';
net.createServer().listen(${port}, '127.0.0.1');
console.log('banner');
setTimeout(() => {
  console.log('Total: 15 productions sourced.');
  process.stdout.write('\\nsoar % ');
}, 300);
`,
      { mode: 0o755 }
    );
    const chunks: string[] = [];
    const handle = await launchSoarProcess(
      { executable: exe, sourceFile: '/x.soar', port, onOutput: t => chunks.push(t) },
      5000,
      5000
    );
    try {
      assert.match(handle.startupOutput, /Total: 15 productions sourced\./);
      assert.match(handle.startupOutput, / % $/);
      assert.ok(chunks.join('').includes('banner'));
    } finally {
      handle.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('parsePrintEvent extracts and unescapes the message of a print event', () => {
    const xml =
      '<sml><command name="event"><arg param="eventid" type="string">print</arg>' +
      '<arg param="message" type="string">     1:    O: O1 (a &amp; b) &lt;x&gt;\n</arg></command></sml>';
    assert.strictEqual(parsePrintEvent(xml), '     1:    O: O1 (a & b) <x>\n');
    assert.strictEqual(parsePrintEvent('<arg param="eventid">before-apply-phase</arg>'), undefined);
  });

  test('AgentLog buffers until a sink attaches, then forwards directly', () => {
    const log = new AgentLog();
    log.write('startup\n');
    log.writeInfo('hello');
    const seen: Array<[string, string]> = [];
    log.attach((text, category) => seen.push([text, category]));
    log.write('trace\n', 'stderr');
    assert.deepStrictEqual(seen, [
      ['startup\n', 'stdout'],
      ['[soar-dev-tools] hello\n', 'console'],
      ['trace\n', 'stderr'],
    ]);
  });
});
