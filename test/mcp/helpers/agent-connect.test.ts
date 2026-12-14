import * as assert from 'assert';
import * as net from 'net';
import { SoarMcpCore } from '../../../src/mcp/soarMcpCore.js';

// A fake SML kernel (4-byte length-framed XML) that answers `version` and `get_agent_list`, and
// keeps its client sockets so a test can drop them, as a kernel that exits or restarts does.
function startFakeKernel(): Promise<{
  server: net.Server;
  port: number;
  sockets: Set<net.Socket>;
}> {
  const sockets = new Set<net.Socket>();
  return new Promise(resolve => {
    const server = net.createServer(socket => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 4) {
          const length = buffer.readUInt32BE(0);
          if (buffer.length < length + 4) {
            return;
          }
          const xml = buffer.subarray(4, length + 4).toString('utf8');
          buffer = buffer.subarray(length + 4);
          const id = xml.match(/\bid="(\d+)"/)?.[1] ?? '0';
          const command = xml.match(/<command name="([^"]+)"/)?.[1] ?? '';
          const result =
            command === 'version'
              ? '<result output="raw">fake-kernel-1.0</result>'
              : command === 'get_agent_list'
                ? '<result output="structured"><name>soar1</name></result>'
                : '<result output="raw"></result>';
          const payload = Buffer.from(
            `<sml doctype="response" id="${id}" ack="${id}" smlversion="0.0.0">${result}</sml>`,
            'utf8'
          );
          const prefix = Buffer.alloc(4);
          prefix.writeUInt32BE(payload.length, 0);
          socket.write(Buffer.concat([prefix, payload]));
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0, sockets });
    });
  });
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('condition not met in time');
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

suite('MCP agent_runtime_connect', () => {
  let server: net.Server;
  let port: number;
  let sockets: Set<net.Socket>;

  setup(async () => {
    ({ server, port, sockets } = await startFakeKernel());
  });

  teardown(() => {
    server.close();
  });

  test('Should reconnect to the same host and port after the kernel closed the socket', async () => {
    const core = new SoarMcpCore();
    const first = await core.debugConnect({ host: '127.0.0.1', port });
    assert.strictEqual(first.connected, true);
    assert.strictEqual((await core.debugGetStatus()).running, true);

    // The agent restarts: the kernel side of the socket goes away.
    for (const socket of sockets) {
      socket.destroy();
    }
    await waitFor(() => sockets.size === 0);
    // The client sees the close (its socket field is cleared by the 'close' handler).
    await waitFor(
      () =>
        (core as unknown as { debugClient?: { socket?: unknown } }).debugClient?.socket ===
        undefined
    );
    assert.strictEqual((await core.debugGetStatus()).running, false);

    // Before the fix this failed with "SML client is not connected": host and port were unchanged,
    // so the dead client was kept.
    const second = await core.debugConnect({ host: '127.0.0.1', port });
    assert.strictEqual(second.connected, true);
    assert.strictEqual(second.version, 'fake-kernel-1.0');
    assert.strictEqual((await core.debugGetStatus()).running, true);

    await core.debugDisconnect();
  });
});
