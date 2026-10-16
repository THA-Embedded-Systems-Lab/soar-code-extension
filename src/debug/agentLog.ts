/** Output category of the DAP `output` event the Debug Console understands. */
export type AgentLogCategory = 'stdout' | 'stderr' | 'console';

export type AgentLogSink = (text: string, category: AgentLogCategory) => void;

/**
 * Output of a Soar process we spawned (`soar.startAgentAndDebug`). The launch provider writes the
 * startup output before any debug session exists, so text is buffered until the debug adapter
 * attaches a sink that forwards it to the Debug Console. Pure (no `vscode` import).
 */
export class AgentLog {
  private sink: AgentLogSink | undefined;
  private buffer: Array<[string, AgentLogCategory]> = [];

  /** Appends raw process or trace output. */
  public write(text: string, category: AgentLogCategory = 'stdout'): void {
    if (this.sink) {
      this.sink(text, category);
    } else {
      this.buffer.push([text, category]);
    }
  }

  /** Writes an extension-generated status line, to tell it apart from Soar's own output. */
  public writeInfo(line: string): void {
    this.write(`[soar-dev-tools] ${line}\n`, 'console');
  }

  /** Forwards everything from now on to `sink`, after replaying what was buffered. */
  public attach(sink: AgentLogSink): void {
    this.sink = sink;
    for (const [text, category] of this.buffer.splice(0)) {
      sink(text, category);
    }
  }

  public detach(): void {
    this.sink = undefined;
  }
}

/** Logs of spawned Soar processes, keyed by `soarProcessId` (so the adapter can reach them). */
export const agentLogs = new Map<string, AgentLog>();
