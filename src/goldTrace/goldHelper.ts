/**
 * Client of the gold trace viewer's helper (`scripts/gold_viewer.py` of explainable-soar-agents),
 * a process that answers JSON lines: `{id, method, params}` → `{id, result}` or `{id, error}`.
 * No `vscode` import, so tests drive it with a fake process.
 */

import { spawn, type ChildProcess } from 'child_process';

export type SpawnHelper = () => Pick<ChildProcess, 'stdin' | 'stdout' | 'stderr' | 'on' | 'kill'>;

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** Starts `command` (a shell command line) in `cwd`. */
export function spawnCommand(command: string, cwd: string): SpawnHelper {
  return () => spawn(command, { cwd, shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
}

export class GoldHelper {
  private process: ReturnType<SpawnHelper> | undefined;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private buffer = '';
  private exited: string | undefined;

  constructor(
    private readonly start: SpawnHelper,
    private readonly log: (text: string) => void = () => undefined
  ) {}

  /** Asks the helper; starts it on first use (and again after it exited). */
  request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const proc = this.ensure();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      proc.stdin!.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  dispose(): void {
    this.process?.kill();
    this.process = undefined;
    this.failAll('the gold trace viewer was closed');
  }

  private ensure(): ReturnType<SpawnHelper> {
    if (this.process) {
      return this.process;
    }
    const proc = this.start();
    this.process = proc;
    this.exited = undefined;
    this.buffer = '';
    proc.stdout!.setEncoding('utf8');
    proc.stdout!.on('data', (chunk: string) => this.receive(chunk));
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => this.log(chunk));
    proc.on('error', (error: Error) =>
      this.stopped(proc, `could not start the helper: ${error.message}`)
    );
    proc.on('exit', (code: number | null) =>
      this.stopped(proc, `the helper exited (code ${code})`)
    );
    return proc;
  }

  private stopped(proc: ReturnType<SpawnHelper>, reason: string): void {
    if (this.process !== proc) {
      return;
    }
    this.process = undefined;
    this.exited = reason;
    this.failAll(reason);
  }

  private failAll(reason: string): void {
    for (const p of this.pending.values()) {
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) {
        continue;
      }
      let answer: { id?: number; result?: unknown; error?: string };
      try {
        answer = JSON.parse(line);
      } catch {
        this.log(`not an answer: ${line}\n`);
        continue;
      }
      const p = answer.id === undefined ? undefined : this.pending.get(answer.id);
      if (!p) {
        this.log(`an answer to no request: ${line}\n`);
        continue;
      }
      this.pending.delete(answer.id!);
      if (answer.error !== undefined) {
        p.reject(new Error(answer.error));
      } else {
        p.resolve(answer.result);
      }
    }
  }

  /** Why the helper stopped, if it did. */
  get stoppedReason(): string | undefined {
    return this.exited;
  }
}
