import * as vscode from 'vscode';
import { WorkingMemorySnapshot } from './workingMemory.js';
import { buildWorkingMemoryGraph } from './workingMemoryGraph.js';

const NO_SESSION_MESSAGE =
  'No active Soar debug session. Start one with “Soar: Start Agent and Debug” or attach to a running kernel.';

/**
 * Editor-area webview showing the live working memory of the active `soar-sml`
 * debug session, rendered by the same React Flow bundle as the datamap graph
 * (read-only). Refreshes whenever the adapter reports a stop.
 */
export class WorkingMemoryPanel {
  public static readonly viewType = 'soarWorkingMemoryGraph';
  private static current: WorkingMemoryPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private ready = false;
  private refreshToken = 0;

  static show(extensionUri: vscode.Uri): WorkingMemoryPanel {
    if (WorkingMemoryPanel.current) {
      WorkingMemoryPanel.current.panel.reveal(vscode.ViewColumn.Beside);
      void WorkingMemoryPanel.current.refresh();
      return WorkingMemoryPanel.current;
    }
    const panel = vscode.window.createWebviewPanel(
      WorkingMemoryPanel.viewType,
      'Soar Working Memory',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
      }
    );
    WorkingMemoryPanel.current = new WorkingMemoryPanel(panel, extensionUri);
    return WorkingMemoryPanel.current;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly extensionUri: vscode.Uri
  ) {
    panel.webview.html = this.renderHtml();
    panel.webview.onDidReceiveMessage(
      (msg: { type: string }) => {
        if (msg.type === 'ready') {
          this.ready = true;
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
      vscode.debug.onDidChangeActiveDebugSession(() => void this.refresh())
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
      this.post(null, NO_SESSION_MESSAGE);
      return;
    }
    try {
      const snapshot = (await session.customRequest('soarWorkingMemory')) as WorkingMemorySnapshot;
      if (token !== this.refreshToken) {
        return;
      }
      if (snapshot.states.length === 0) {
        this.post(null, 'The Soar agent has no goal stack yet.');
        return;
      }
      this.post(buildWorkingMemoryGraph(snapshot));
    } catch (error: any) {
      if (token === this.refreshToken) {
        this.post(null, `Failed to read working memory: ${error?.message ?? String(error)}`);
      }
    }
  }

  private post(graph: unknown, emptyMessage?: string): void {
    void this.panel.webview.postMessage({ type: 'graph', graph, emptyMessage });
  }

  private dispose(): void {
    WorkingMemoryPanel.current = undefined;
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
  <title>Soar Working Memory</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
