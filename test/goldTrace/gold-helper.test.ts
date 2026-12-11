import * as assert from 'assert';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { GoldHelper, type SpawnHelper } from '../../src/goldTrace/goldHelper.js';

/** A helper process of streams: the test reads its requests and writes its answers. */
class FakeHelper extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  requests: { id: number; method: string; params: Record<string, unknown> }[] = [];

  constructor() {
    super();
    let buffer = '';
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        this.requests.push(JSON.parse(buffer.slice(0, newline)));
        buffer = buffer.slice(newline + 1);
      }
    });
  }

  kill(): boolean {
    this.killed = true;
    return true;
  }

  answer(text: string): void {
    this.stdout.write(text);
  }
}

const tick = () => new Promise(resolve => setImmediate(resolve));

function helper(): { client: GoldHelper; started: FakeHelper[]; log: string[] } {
  const started: FakeHelper[] = [];
  const log: string[] = [];
  const spawn = (() => {
    const fake = new FakeHelper();
    started.push(fake);
    return fake;
  }) as unknown as SpawnHelper;
  return { client: new GoldHelper(spawn, text => log.push(text)), started, log };
}

suite('GoldHelper', () => {
  test('pairs answers with requests by id, in any order and across chunks', async () => {
    const { client, started } = helper();
    const a = client.request('item', { id: 'x' });
    const b = client.request('info');
    await tick();
    const fake = started[0];
    assert.deepStrictEqual(
      fake.requests.map(r => [r.id, r.method, r.params]),
      [
        [1, 'item', { id: 'x' }],
        [2, 'info', {}],
      ]
    );
    fake.answer('{"id": 2, "result": {"soar_found": true}}\n{"id": 1, "res');
    fake.answer('ult": [1, 2]}\n');
    assert.deepStrictEqual(await b, { soar_found: true });
    assert.deepStrictEqual(await a, [1, 2]);
    assert.strictEqual(started.length, 1, 'one process for every request');
  });

  test('an error answer rejects its request with the message', async () => {
    const { client, started } = helper();
    const a = client.request('add');
    await tick();
    started[0].answer('{"id": 1, "error": "already in the gold trace"}\n');
    await assert.rejects(a, /already in the gold trace/);
  });

  test('lines that are no answer go to the log; stderr too', async () => {
    const { client, started, log } = helper();
    const a = client.request('info');
    await tick();
    started[0].stderr.write('loading snapshot\n');
    started[0].answer('noise\n{"id": 99, "result": 1}\n{"id": 1, "result": null}\n');
    assert.strictEqual(await a, null);
    await tick();
    assert.ok(log.some(l => l.includes('loading snapshot')));
    assert.ok(log.some(l => l.startsWith('not an answer: noise')));
    assert.ok(log.some(l => l.startsWith('an answer to no request')));
  });

  test('an exit rejects what is pending, and the next request starts the helper again', async () => {
    const { client, started } = helper();
    const a = client.request('memory');
    await tick();
    started[0].emit('exit', 1);
    await assert.rejects(a, /exited \(code 1\)/);
    assert.match(client.stoppedReason!, /exited/);
    const b = client.request('info');
    await tick();
    assert.strictEqual(started.length, 2);
    started[1].answer('{"id": 2, "result": "ok"}\n');
    assert.strictEqual(await b, 'ok');
    assert.strictEqual(client.stoppedReason, undefined);
  });

  test('dispose kills the helper and rejects what is pending', async () => {
    const { client, started } = helper();
    const a = client.request('timeline');
    await tick();
    client.dispose();
    assert.ok(started[0].killed);
    await assert.rejects(a, /closed/);
  });
});
