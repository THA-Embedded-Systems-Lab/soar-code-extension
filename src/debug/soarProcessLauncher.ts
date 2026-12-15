import * as childProcess from 'child_process';
import * as net from 'net';
import * as path from 'path';

export const DEFAULT_SOAR_PORT = 12121;

export interface SoarLaunchOptions {
  /** Absolute path to the `soar` CLI executable. */
  executable: string;
  /** Absolute path to the file sourced on load (`-s`). */
  sourceFile: string;
  /** Port the kernel listens on (`-p`). Default 12121. */
  port?: number;
  /** Launch kernel in a new thread (`-l`). Default true. */
  listen?: boolean;
  /** Disable syntax coloring (`-n`). Default true, so SML/log output stays free of escape codes. */
  noColor?: boolean;
  /** Extra CLI arguments appended after the managed ones. */
  extraArgs?: readonly string[];
  cwd?: string;
  /** Called with every raw stdout/stderr chunk as it arrives. */
  onOutput?: (text: string, stream: 'stdout' | 'stderr') => void;
}

export type SoarPlatformKey = 'darwin' | 'linux' | 'win32';

/** Settings key suffix per platform: `soar-dev-tools.executablePath.<suffix>`. */
export function platformSettingSuffix(platform: NodeJS.Platform): 'macos' | 'linux' | 'windows' {
  if (platform === 'darwin') {
    return 'macos';
  }
  if (platform === 'win32') {
    return 'windows';
  }
  return 'linux';
}

/**
 * Quotes a value as one word of a Soar command line. The CLI turns `-s <file>` into the command
 * `source <file>` without quoting it, and Soar's tokenizer (`Core/shared/tokenizer.h`) splits
 * unquoted words at whitespace and drops backslashes as escapes. Inside double quotes only
 * backslash escapes apply, so escaping `\` and `"` keeps paths with spaces and Windows
 * backslashes intact.
 */
export function quoteSoarWord(value: string): string {
  return `"${value.replace(/[\\"]/g, c => `\\${c}`)}"`;
}

/** Validates options and builds the argv for the soar executable. Throws on invalid input. */
export function buildSoarArgs(options: SoarLaunchOptions): string[] {
  if (!options.sourceFile || !path.isAbsolute(options.sourceFile)) {
    throw new Error(`Soar source file must be an absolute path (got "${options.sourceFile}").`);
  }
  const port = options.port ?? DEFAULT_SOAR_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid Soar port: ${port}`);
  }
  const args: string[] = [];
  if (options.listen ?? true) {
    args.push('-l');
  }
  if (options.noColor ?? true) {
    args.push('-n');
  }
  args.push('-p', String(port), '-s', quoteSoarWord(options.sourceFile));
  if (options.extraArgs) {
    args.push(...options.extraArgs);
  }
  return args;
}

export interface SoarProcessHandle {
  readonly child: childProcess.ChildProcess;
  readonly port: number;
  /** Collected stdout/stderr lines (for diagnostics). */
  readonly output: string[];
  /** Everything the CLI printed until it reached its interactive prompt (i.e. after `-s` sourcing). */
  readonly startupOutput: string;
  dispose(): void;
}

/** Resolves once something accepts TCP connections on host:port, rejects on timeout or `abort`. */
export function waitForPort(
  host: string,
  port: number,
  timeoutMs: number,
  abort?: Promise<never>
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let cancelled = false;
  const poll = new Promise<void>((resolve, reject) => {
    const attempt = () => {
      if (cancelled) {
        return;
      }
      const socket = net.connect({ host, port });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Timed out waiting for Soar kernel on ${host}:${port}`));
        } else {
          setTimeout(attempt, 150);
        }
      });
    };
    attempt();
  });
  const raced = abort ? Promise.race([poll, abort]) : poll;
  return raced.finally(() => {
    cancelled = true;
  });
}

/** Whether something accepts connections on this local port. */
function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      socket.destroy();
      if (error.code === 'ECONNREFUSED') {
        resolve(false);
      } else {
        reject(error);
      }
    });
  });
}

/**
 * Port for a Soar kernel we are about to start. A kernel whose port is taken keeps running without
 * a listener, so the debugger would silently connect to whatever agent already listens there.
 * Without a requested port: the default one if free, otherwise any free port.
 */
export async function chooseSoarPort(
  requested?: number,
  preferred = DEFAULT_SOAR_PORT
): Promise<number> {
  if (!(await isPortInUse(requested ?? preferred))) {
    return requested ?? preferred;
  }
  if (requested !== undefined) {
    throw new Error(
      `port ${requested} is already in use, probably by another Soar agent. ` +
        'Stop it, or remove "port" from the launch configuration to use a free one.'
    );
  }
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** Sourcing a large agent can take a while; after this we attach anyway. */
const STARTUP_TIMEOUT_MS = 60000;

/** Resolves when `done()` turns true or the timeout passes (not an error); rejects on `abort`. */
async function waitForStartup(
  done: () => boolean,
  timeoutMs: number,
  abort: Promise<never>
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let timer: NodeJS.Timeout | undefined;
  const poll = new Promise<void>(resolve => {
    const tick = () => {
      if (done() || Date.now() >= deadline) {
        resolve();
      } else {
        timer = setTimeout(tick, 100);
      }
    };
    tick();
  });
  try {
    await Promise.race([poll, abort]);
  } finally {
    clearTimeout(timer);
  }
}

/** Spawns the Soar CLI and waits until its SML listener accepts connections. */
export async function launchSoarProcess(
  options: SoarLaunchOptions,
  timeoutMs = 15000,
  startupTimeoutMs = STARTUP_TIMEOUT_MS
): Promise<SoarProcessHandle> {
  const args = buildSoarArgs(options);
  const port = options.port ?? DEFAULT_SOAR_PORT;
  const child = childProcess.spawn(options.executable, args, {
    cwd: options.cwd ?? path.dirname(options.sourceFile),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const output: string[] = [];
  let startupOutput = '';
  let promptSeen = false;
  const collect = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
    const text = chunk.toString();
    options.onOutput?.(text, stream);
    if (!promptSeen) {
      startupOutput += text;
      // The CLI flushes its `<agent> % ` prompt once `-s` sourcing is done (see soar_cli.cpp).
      promptSeen = / % $/.test(startupOutput);
    }
    output.push(...text.split(/\r?\n/).filter(Boolean));
    if (output.length > 500) {
      output.splice(0, output.length - 500);
    }
  };
  child.stdout?.on('data', collect('stdout'));
  child.stderr?.on('data', collect('stderr'));

  const exited = new Promise<never>((_, reject) => {
    child.once('error', err => reject(new Error(`Failed to start Soar: ${err.message}`)));
    child.once('exit', code =>
      reject(
        new Error(
          `Soar exited early (code ${code}).${output.length ? '\n' + output.slice(-10).join('\n') : ''}`
        )
      )
    );
  });
  exited.catch(() => undefined); // avoid unhandled rejection after startup succeeded

  try {
    await waitForPort('127.0.0.1', port, timeoutMs, exited);
    await waitForStartup(() => promptSeen, startupTimeoutMs, exited);
  } catch (error) {
    child.kill();
    throw error;
  }

  return {
    child,
    port,
    output,
    get startupOutput() {
      return startupOutput;
    },
    dispose: () => {
      if (!child.killed && child.exitCode === null) {
        child.kill();
      }
    },
  };
}
