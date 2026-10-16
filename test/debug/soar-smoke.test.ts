import * as assert from 'assert';
import * as childProcess from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { SmlSocketClient } from '../../src/debug/smlSocketClient.js';
import { parsePrintEvent } from '../../src/debug/soarSmlDebugAdapter.js';
import { launchSoarProcess } from '../../src/debug/soarProcessLauncher.js';
import { findLoaderScript } from '../../src/layout/layoutPaths.js';

/**
 * Smoke test against a real Soar kernel. The executable comes from `SOAR_EXECUTABLE`, a sibling
 * checkout (`../Soar/install/bin/soar`) or PATH. Without one the suite is skipped, unless
 * `SOAR_SMOKE_REQUIRED=1` (set in CI) turns a missing kernel or agent into a failure.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const required = process.env.SOAR_SMOKE_REQUIRED === '1';
const vsa = path.resolve(here, '../legacy-agents/Agents/water-jug-simple/water-jug.vsa.json');

function findSoar(): string | undefined {
  // An explicit SOAR_EXECUTABLE is authoritative: no silent fallback to another kernel.
  if (process.env.SOAR_EXECUTABLE) {
    return fs.existsSync(process.env.SOAR_EXECUTABLE) ? process.env.SOAR_EXECUTABLE : undefined;
  }
  const candidates = [path.resolve(here, '../../../Soar/install/bin/soar')];
  const lookup = childProcess.spawnSync(process.platform === 'win32' ? 'where' : 'which', ['soar']);
  if (lookup.status === 0) {
    candidates.push(lookup.stdout.toString().split(/\r?\n/)[0]);
  }
  return candidates.find((c): c is string => !!c && fs.existsSync(c));
}

function freePort(): Promise<number> {
  return new Promise(resolve => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const port = (probe.address() as net.AddressInfo).port;
      probe.close(() => resolve(port));
    });
  });
}

suite('soar kernel smoke test (water-jug-simple)', function () {
  this.timeout(60000);
  const exe = findSoar();

  function requireSetup(ctx: Mocha.Context, ok: boolean, what: string): void {
    if (ok) {
      return;
    }
    assert.ok(!required, `${what} (SOAR_SMOKE_REQUIRED=1)`);
    ctx.skip();
  }

  test('the loader script is <project>.soar, not _firstload.soar', function () {
    requireSetup(this, fs.existsSync(vsa), 'legacy-agents submodule missing');
    assert.strictEqual(findLoaderScript(vsa), path.join(path.dirname(vsa), 'water-jug.soar'));
  });

  test('sourcing the loader loads the productions and runs operators', async function () {
    requireSetup(this, fs.existsSync(vsa), 'legacy-agents submodule missing');
    requireSetup(this, !!exe, 'no Soar executable (set SOAR_EXECUTABLE)');
    const loader = findLoaderScript(vsa)!;
    const port = await freePort();
    const handle = await launchSoarProcess({ executable: exe!, sourceFile: loader, port });
    const client = new SmlSocketClient({ host: '127.0.0.1', port });
    try {
      assert.match(handle.startupOutput, /Total: 15 productions sourced\./);

      await client.connect();
      const printed: string[] = [];
      client.onIncomingCall(message => {
        const text = parsePrintEvent(message.rawXml);
        if (text !== undefined) {
          printed.push(text);
        }
      });
      const call = (name: string, args: Array<{ param: string; value: string }>) =>
        client.call(name, args, { output: 'raw' });
      await call('register_for_event', [
        { param: 'agent', value: 'soar' },
        { param: 'eventid', value: 'print' },
      ]);

      const names = await call('cmdline', [
        { param: 'agent', value: 'soar' },
        { param: 'line', value: 'print --all --name' },
      ]);
      const productions = (names.result?.text ?? '').split(/\r?\n/).filter(l => l.trim());
      assert.strictEqual(productions.length, 15);
      assert.ok(productions.some(p => p.includes('water-jug*propose*fill')));

      const run = await call('cmdline', [
        { param: 'agent', value: 'soar' },
        { param: 'line', value: 'run -d 3' },
      ]);
      assert.match(run.result?.text ?? '', /3 decision cycles executed/);
      await new Promise(resolve => setTimeout(resolve, 300));
      assert.match(printed.join(''), /1:\s+O: O\d+ \(initialize-water-jug\)/);
    } finally {
      client.disconnect();
      handle.dispose();
    }
  });

  test('sourcing _firstload.soar alone loads nothing (why it is not the entry)', async function () {
    requireSetup(this, fs.existsSync(vsa), 'legacy-agents submodule missing');
    requireSetup(this, !!exe, 'no Soar executable (set SOAR_EXECUTABLE)');
    const firstload = path.join(path.dirname(vsa), 'water-jug', '_firstload.soar');
    const handle = await launchSoarProcess({
      executable: exe!,
      sourceFile: firstload,
      port: await freePort(),
    });
    try {
      assert.match(handle.startupOutput, /Total: 0 productions sourced\./);
    } finally {
      handle.dispose();
    }
  });
});
