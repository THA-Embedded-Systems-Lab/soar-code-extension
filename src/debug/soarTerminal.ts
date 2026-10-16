import * as vscode from 'vscode';

/**
 * Read-only terminal that mirrors the stdout/stderr of a Soar process we spawned
 * (`soar.startAgentAndDebug`), so source/load messages and agent traces are visible.
 */
export class SoarTerminal implements vscode.Disposable {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  private readonly closeEmitter = new vscode.EventEmitter<number | void>();
  private readonly terminal: vscode.Terminal;
  private buffer = '';
  private opened = false;

  constructor(name: string) {
    const pty: vscode.Pseudoterminal = {
      onDidWrite: this.writeEmitter.event,
      onDidClose: this.closeEmitter.event,
      open: () => {
        this.opened = true;
        if (this.buffer) {
          this.writeEmitter.fire(this.buffer);
          this.buffer = '';
        }
      },
      close: () => undefined,
    };
    this.terminal = vscode.window.createTerminal({ name, pty });
    this.terminal.show(true);
  }

  /** Appends raw process output (LF line endings are converted for the terminal). */
  public write(text: string): void {
    const converted = text.replace(/\r?\n/g, '\r\n');
    if (this.opened) {
      this.writeEmitter.fire(converted);
    } else {
      this.buffer += converted;
    }
  }

  /** Writes an extension-generated status line (dimmed, to tell it apart from Soar output). */
  public writeInfo(line: string): void {
    this.write(`\u001b[2m[soar-dev-tools] ${line}\u001b[0m\n`);
  }

  public dispose(): void {
    this.terminal.dispose();
    this.writeEmitter.dispose();
    this.closeEmitter.dispose();
  }
}

/** Terminals of spawned Soar processes, keyed by `soarProcessId` (so the adapter can reach them). */
export const soarTerminals = new Map<string, SoarTerminal>();
