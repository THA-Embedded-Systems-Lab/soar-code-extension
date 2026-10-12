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
  args.push('-p', String(port), '-s', options.sourceFile);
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

/** Spawns the Soar CLI and waits until its SML listener accepts connections. */
export async function launchSoarProcess(
  options: SoarLaunchOptions,
  timeoutMs = 15000
): Promise<SoarProcessHandle> {
  const args = buildSoarArgs(options);
  const port = options.port ?? DEFAULT_SOAR_PORT;
  const child = childProcess.spawn(options.executable, args, {
    cwd: options.cwd ?? path.dirname(options.sourceFile),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const output: string[] = [];
  const collect = (chunk: Buffer) => {
    output.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
    if (output.length > 500) {
      output.splice(0, output.length - 500);
    }
  };
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);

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
  } catch (error) {
    child.kill();
    throw error;
  }

  return {
    child,
    port,
    output,
    dispose: () => {
      if (!child.killed && child.exitCode === null) {
        child.kill();
      }
    },
  };
}
