import * as assert from 'assert';
import * as net from 'net';
import {
  buildSoarArgs,
  platformSettingSuffix,
  waitForPort,
} from '../../src/debug/soarProcessLauncher.js';

suite('soarProcessLauncher', () => {
  test('builds default args', () => {
    assert.deepStrictEqual(
      buildSoarArgs({ executable: 'soar', sourceFile: '/a/b/_firstload.soar' }),
      ['-l', '-n', '-p', '12121', '-s', '/a/b/_firstload.soar']
    );
  });

  test('honors listen=false, port and extra args', () => {
    const args = buildSoarArgs({
      executable: 'soar',
      sourceFile: '/x.soar',
      listen: false,
      port: 4000,
      extraArgs: ['-q'],
    });
    assert.deepStrictEqual(args, ['-n', '-p', '4000', '-s', '/x.soar', '-q']);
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
});
