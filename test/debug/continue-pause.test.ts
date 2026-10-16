import * as assert from 'assert';
import * as net from 'net';
import { SoarSmlDebugAdapter } from '../../src/debug/soarSmlDebugAdapter.js';

// Fake kernel: `run` blocks until `stop` arrives (like the real kernel), everything else answers
// immediately. Mirrors what was observed on a real Soar 9.6 kernel.
function startBlockingKernel(): Promise<{ server: net.Server; port: number }> {
  return new Promise(resolve => {
    let pendingRun: ((xml: string) => void) | undefined;
    const server = net.createServer(socket => {
      let buffer = Buffer.alloc(0);
      const send = (xml: string) => {
        const payload = Buffer.from(xml, 'utf8');
        const prefix = Buffer.alloc(4);
        prefix.writeUInt32BE(payload.length, 0);
        socket.write(Buffer.concat([prefix, payload]));
      };
      socket.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length >= 4) {
          const length = buffer.readUInt32BE(0);
          if (buffer.length < length + 4) {
            return;
          }
          const xml = buffer.subarray(4, length + 4).toString('utf8');
          buffer = buffer.subarray(length + 4);
          const id = /\bid="(\d+)"/.exec(xml)?.[1] ?? '0';
          const name = /<command name="([^"]+)"/.exec(xml)?.[1] ?? '';
          const line = /<arg param="line">([^<]*)<\/arg>/.exec(xml)?.[1] ?? '';
          const reply = (body: string) =>
            send(`<sml doctype="response" id="${id}" ack="${id}">${body}</sml>`);
          if (name === 'version') {
            reply('<result output="raw">fake</result>');
          } else if (name === 'get_agent_list') {
            reply('<result output="structured"><name>soar</name></result>');
          } else if (name === 'cmdline' && line === 'run') {
            pendingRun = body => reply(body);
          } else if (name === 'cmdline' && line === 'stop') {
            reply('<result output="raw"></result>');
            pendingRun?.('<result output="raw">--&gt; 7 decision cycles executed.</result>');
            pendingRun = undefined;
          } else if (name === 'cmdline' && line === 'init-soar') {
            reply('<result output="raw">Agent reinitialized.</result>');
            // Like the real kernel: announce the reinitialization to registered clients.
            send(
              '<sml doctype="call" id="900"><command name="event"><arg param="agent">soar</arg>' +
                '<arg param="eventid">after-agent-reinitialized</arg></command></sml>'
            );
          } else if (name === 'cmdline' && (line === 'run -d 1' || line === 'external-step')) {
            // A run ended. The real kernel announces after-run-ends to registered clients, whoever
            // started the run, before the command's own reply.
            send(
              '<sml doctype="call" id="901"><command name="event"><arg param="agent">soar</arg>' +
                '<arg param="eventid">after-run-ends</arg></command></sml>'
            );
            reply('<result output="raw">--&gt; 1 decision cycle executed.</result>');
          } else if (name === 'cmdline' && line.startsWith('print')) {
            reply('<result output="raw">(S1 ^superstate nil)</result>');
          } else {
            reply('<result output="raw"></result>');
          }
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: (server.address() as net.AddressInfo).port });
    });
  });
}

suite('debug adapter: continue / pause', () => {
  test('continue returns at once (Pause button), pause stops the run and reports the stop', async () => {
    const { server, port } = await startBlockingKernel();
    const adapter = new SoarSmlDebugAdapter();
    const sent: any[] = [];
    adapter.onDidSendMessage(m => sent.push(m));
    const waitFor = async (predicate: () => boolean, what: string) => {
      const deadline = Date.now() + 3000;
      while (!predicate()) {
        if (Date.now() > deadline) {
          assert.fail(`timed out waiting for ${what}`);
        }
        await new Promise(r => setTimeout(r, 10));
      }
    };
    const request = (seq: number, command: string, args: object = {}) =>
      adapter.handleMessage({ seq, type: 'request', command, arguments: args } as any);
    const events = (name: string) => sent.filter(m => m.type === 'event' && m.event === name);

    try {
      request(1, 'initialize');
      request(2, 'launch', { host: '127.0.0.1', port, agent: 'soar' });
      await waitFor(() => events('stopped').length === 1, 'initial stop');

      request(3, 'continue', { threadId: 1 });
      await waitFor(
        () => sent.some(m => m.type === 'response' && m.request_seq === 3),
        'continue reply'
      );
      assert.strictEqual(events('continued').length, 1);
      await new Promise(r => setTimeout(r, 150));
      assert.strictEqual(events('stopped').length, 1, 'no stop while the agent is running');

      request(4, 'pause', { threadId: 1 });
      await waitFor(() => events('stopped').length === 2, 'stop after pause');
      assert.ok(sent.some(m => m.type === 'response' && m.request_seq === 4 && m.success));
      assert.strictEqual(events('stopped')[1].body.reason, 'pause');
    } finally {
      adapter.dispose();
      server.close();
    }
  });

  async function withAdapter(
    scenario: (ctx: {
      sent: any[];
      request: (seq: number, command: string, args?: object) => void;
      events: (name: string) => any[];
      waitFor: (predicate: () => boolean, what: string) => Promise<void>;
    }) => Promise<void>
  ): Promise<void> {
    const { server, port } = await startBlockingKernel();
    const adapter = new SoarSmlDebugAdapter();
    const sent: any[] = [];
    adapter.onDidSendMessage(m => sent.push(m));
    const waitFor = async (predicate: () => boolean, what: string) => {
      const deadline = Date.now() + 3000;
      while (!predicate()) {
        if (Date.now() > deadline) {
          assert.fail(`timed out waiting for ${what}`);
        }
        await new Promise(r => setTimeout(r, 10));
      }
    };
    const request = (seq: number, command: string, args: object = {}) =>
      adapter.handleMessage({ seq, type: 'request', command, arguments: args } as any);
    try {
      request(1, 'initialize');
      request(2, 'launch', { host: '127.0.0.1', port, agent: 'soar' });
      await waitFor(
        () => sent.some(m => m.type === 'event' && m.event === 'stopped'),
        'initial stop'
      );
      await scenario({
        sent,
        request,
        events: name => sent.filter(m => m.type === 'event' && m.event === name),
        waitFor,
      });
    } finally {
      adapter.dispose();
      server.close();
    }
  }

  test('restart (green arrow) re-initializes the agent instead of disconnecting', async () => {
    await withAdapter(async ({ sent, request, events, waitFor }) => {
      const init = sent.find(m => m.type === 'response' && m.command === 'initialize');
      assert.strictEqual(init.body.supportsRestartRequest, true);
      request(10, 'restart');
      await waitFor(
        () => sent.some(m => m.type === 'response' && m.request_seq === 10),
        'restart reply'
      );
      assert.ok(sent.find(m => m.request_seq === 10).success);
      await waitFor(() => events('stopped').length === 2, 'stop after init');
      assert.strictEqual(events('stopped')[1].body.reason, 'entry');
      const phases = events('soarPhaseChanged');
      assert.strictEqual(phases[phases.length - 1].body.phase, 'input');
    });
  });

  test('init-soar typed in the debug console resyncs the views too', async () => {
    await withAdapter(async ({ request, events, waitFor }) => {
      request(10, 'evaluate', { expression: 'init-soar', context: 'repl' });
      await waitFor(() => events('stopped').length === 2, 'stop after console init');
      assert.ok(events('soarWorkingMemoryChanged').length >= 2);
    });
  });

  test('a step requested by the debugger reports exactly one stop', async () => {
    await withAdapter(async ({ request, events, waitFor }) => {
      request(10, 'next', { threadId: 1 });
      await waitFor(() => events('stopped').length === 2, 'stop after next');
      await new Promise(r => setTimeout(r, 300));
      assert.strictEqual(events('stopped').length, 2, 'own run-ends must not double-report');
      assert.strictEqual(events('stopped')[1].body.reason, 'step');
    });
  });

  test('a run ended by someone else (CLI / Java debugger) refreshes the views', async () => {
    await withAdapter(async ({ request, events, waitFor }) => {
      // Debug Console input is sent to the kernel like another client's command would be.
      request(10, 'evaluate', { expression: 'external-step', context: 'repl' });
      await waitFor(() => events('stopped').length === 2, 'stop after external run');
      assert.ok(events('soarWorkingMemoryChanged').length >= 2);
    });
  });

  test('run -d 1 typed in the debug console updates the views once', async () => {
    await withAdapter(async ({ request, events, waitFor }) => {
      request(10, 'evaluate', { expression: 'run -d 1', context: 'repl' });
      await waitFor(() => events('stopped').length === 2, 'stop after console step');
      await new Promise(r => setTimeout(r, 300));
      assert.strictEqual(events('stopped').length, 2);
    });
  });
});
