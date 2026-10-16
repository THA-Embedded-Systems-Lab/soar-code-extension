import * as vscode from 'vscode';
import { graphViewSettingsMessage } from '../datamap/graphViewSettings.js';
import { diffWmes, Wme, WmeDiff, WorkingMemorySnapshot } from './workingMemory.js';
import { buildWorkingMemoryGraph } from './workingMemoryGraph.js';

const NO_SESSION_MESSAGE =
  'No active Soar debug session. Start one with “Soar: Start Agent and Debug” or attach to a running kernel.';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** What a panel shows: the goal-stack graph (no `line`) or the result of one `print` command. */
export interface WorkingMemoryViewSpec {
  /** Unique key; re-opening the same key reveals the existing panel. */
  key: string;
  title: string;
  line?: string;
}

const MAIN_VIEW: WorkingMemoryViewSpec = {
  key: 'main',
  title: 'Soar Working Memory',
};

/**
 * Editor-area webview showing live working memory of the active `soar-sml` debug
 * session, rendered by the same React Flow bundle as the datamap graph (read-only).
 * Refreshes whenever the adapter reports a stop. Vertices whose contents were cut off
 * by the depth limit offer a "reveal" button; revealed identifiers are re-fetched on every
 * refresh until the debug session ends.
 */
export class WorkingMemoryPanel {
  public static readonly viewType = 'soarWorkingMemoryGraph';
  private static readonly panels = new Map<string, WorkingMemoryPanel>();

  private readonly disposables: vscode.Disposable[] = [];
  private ready = false;
  private refreshToken = 0;
  private readonly revealed = new Set<string>();
  private revealedSessionId: string | undefined;
  /** WMEs at the stop before `currentWmes`; the baseline for change marks. */
  private previousWmes: Wme[] | undefined;
  private currentWmes: Wme[] | undefined;
  private currentStopSeq: number | undefined;
  /** Identifies what is being read (session, depth, reveals); a change resets the baseline. */
  private readKey = '';
  private epoch: number | undefined;

  /** The goal-stack graph. */
  static showMain(extensionUri: vscode.Uri): WorkingMemoryPanel {
    return WorkingMemoryPanel.show(extensionUri, MAIN_VIEW);
  }

  /** A view for one print command, e.g. `print <o> -d 3`. */
  static showPrint(extensionUri: vscode.Uri, line: string): WorkingMemoryPanel {
    const normalized = line.trim().replace(/\s+/g, ' ');
    return WorkingMemoryPanel.show(extensionUri, {
      key: `print:${normalized.toLowerCase()}`,
      title: `WM: ${normalized.replace(/^print\s+/i, '')}`,
      line: normalized,
    });
  }

  static show(extensionUri: vscode.Uri, spec: WorkingMemoryViewSpec): WorkingMemoryPanel {
    const existing = WorkingMemoryPanel.panels.get(spec.key);
    if (existing) {
      existing.panel.reveal(undefined, true);
      void existing.refresh();
      return existing;
    }
    const panel = vscode.window.createWebviewPanel(
      WorkingMemoryPanel.viewType,
      spec.title,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
      }
    );
    const created = new WorkingMemoryPanel(panel, extensionUri, spec);
    WorkingMemoryPanel.panels.set(spec.key, created);
    return created;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly extensionUri: vscode.Uri,
    private readonly spec: WorkingMemoryViewSpec
  ) {
    panel.webview.html = this.renderHtml();
    panel.webview.onDidReceiveMessage(
      (msg: { type: string; nodeId?: string }) => {
        if (msg.type === 'ready') {
          this.ready = true;
          void this.refresh();
        } else if (msg.type === 'revealNode' && typeof msg.nodeId === 'string') {
          this.revealed.add(msg.nodeId);
          void this.refresh();
        }
      },
      undefined,
      this.disposables
    );
    this.disposables.push(
      vscode.debug.onDidReceiveDebugSessionCustomEvent(event => {
        if (event.session.type === 'soar-sml' && event.event === 'soarWorkingMemoryChanged') {
          void this.refresh();
        }
      }),
      vscode.debug.onDidTerminateDebugSession(session => {
        if (session.type === 'soar-sml') {
          void this.refresh();
        }
      }),
      vscode.debug.onDidChangeActiveDebugSession(() => void this.refresh()),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (
          e.affectsConfiguration('soar-dev-tools.workingMemory.showChanges') ||
          e.affectsConfiguration('soar-dev-tools.workingMemory.foldEmptyIdentifiers')
        ) {
          void this.refresh();
        }
      })
    );
    panel.onDidDispose(() => this.dispose(), undefined, this.disposables);
  }

  private async refresh(): Promise<void> {
    if (!this.ready) {
      return;
    }
    const token = ++this.refreshToken;
    const session = vscode.debug.activeDebugSession;
    if (!session || session.type !== 'soar-sml') {
      this.revealed.clear();
      this.revealedSessionId = undefined;
      this.resetBaseline();
      this.post(null, NO_SESSION_MESSAGE);
      return;
    }
    if (this.revealedSessionId !== session.id) {
      // New run: identifiers from the previous kernel mean nothing now.
      this.revealed.clear();
      this.revealedSessionId = session.id;
    }
    const configuredDepth = session.configuration?.workingMemoryDepth;
    const revealDepth = vscode.workspace
      .getConfiguration('soar-dev-tools')
      .get<number>('workingMemory.revealDepth', 3);
    try {
      const snapshot = (await session.customRequest('soarWorkingMemory', {
        lines: this.spec.line ? [this.spec.line] : undefined,
        depth: typeof configuredDepth === 'number' ? configuredDepth : 10,
        reveal: { ids: [...this.revealed], depth: revealDepth },
      })) as WorkingMemorySnapshot;
      if (token !== this.refreshToken) {
        return;
      }
      if (this.epoch !== undefined && snapshot.epoch !== this.epoch && this.revealed.size > 0) {
        // Re-initialized: identifiers revealed in the previous run are meaningless now.
        this.revealed.clear();
        this.epoch = snapshot.epoch;
        void this.refresh();
        return;
      }
      this.epoch = snapshot.epoch;
      if (snapshot.wmes.length === 0) {
        this.post(
          null,
          this.spec.line
            ? `No working memory elements match “${this.spec.line}” right now.`
            : 'The Soar agent has no goal stack yet.'
        );
        return;
      }
      const foldEmpty = vscode.workspace
        .getConfiguration('soar-dev-tools')
        .get<boolean>('workingMemory.foldEmptyIdentifiers', true);
      const diff = this.trackChanges(session.id, configuredDepth, snapshot);
      this.post(
        buildWorkingMemoryGraph(diff ? { ...snapshot, wmes: diff.wmes } : snapshot, {
          revealed: this.revealed,
          diff: diff ?? undefined,
        })
      );
    } catch (error: any) {
      if (token === this.refreshToken) {
        this.post(null, `Failed to read working memory: ${error?.message ?? String(error)}`);
      }
    }
  }

  private resetBaseline(): void {
    this.previousWmes = undefined;
    this.currentWmes = undefined;
    this.currentStopSeq = undefined;
    this.readKey = '';
  }

  /**
   * Advances the baseline when the agent has run since the last read and returns the diff against
   * the previous stop, or undefined when change marks are off / there is nothing to compare yet.
   */
  private trackChanges(
    sessionId: string,
    depth: unknown,
    snapshot: WorkingMemorySnapshot
  ): WmeDiff | undefined {
    const key = JSON.stringify([sessionId, depth, snapshot.epoch, [...this.revealed].sort()]);
    if (key !== this.readKey) {
      // Different window onto working memory: old WMEs would show up as bogus changes.
      this.resetBaseline();
      this.readKey = key;
    }
    if (this.currentWmes && snapshot.stopSeq !== this.currentStopSeq) {
      this.previousWmes = this.currentWmes;
    }
    this.currentWmes = snapshot.wmes;
    this.currentStopSeq = snapshot.stopSeq;

    const enabled = vscode.workspace
      .getConfiguration('soar-dev-tools')
      .get<boolean>('workingMemory.showChanges', true);
    if (!enabled || !this.previousWmes) {
      return undefined;
    }
    return diffWmes(this.previousWmes, snapshot.wmes);
  }

  private post(graph: unknown, emptyMessage?: string): void {
    void this.panel.webview.postMessage(graphViewSettingsMessage());
    void this.panel.webview.postMessage({ type: 'graph', graph, emptyMessage });
  }

  private dispose(): void {
    WorkingMemoryPanel.panels.delete(this.spec.key);
    this.disposables.forEach(d => d.dispose());
    this.disposables.length = 0;
  }

  private renderHtml(): string {
    const webview = this.panel.webview;
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'datamapGraphWebview.js')
    );
    const styles = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'datamapGraphWebview.css')
    );
    const nonce = Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 36).toString(36)
    ).join('');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styles}">
  <title>${escapeHtml(this.spec.title)}</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
