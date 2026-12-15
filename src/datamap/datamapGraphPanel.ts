import * as vscode from 'vscode';
import * as fs from 'fs';
import { DatamapProjectContext } from './datamapMetadata.js';
import { DatamapOperationsUi } from './datamapOperationsUi.js';
import { DatamapGraph, buildDatamapGraph } from './datamapGraph.js';
import { buildGraphUsage } from './datamapGraphUsage.js';
import { ProjectSync } from '../layout/projectSync.js';
import { SoarParser } from '../server/soarParser.js';
import { SoarDocument } from '../server/soarTypes.js';
import { affectsGraphViewSettings, graphViewSettingsMessage } from './graphViewSettings.js';

export interface DatamapGraphHost {
  getContext(): DatamapProjectContext | null;
  /** Called after an interactive edit succeeded so the tree views refresh (which refreshes the graph too). */
  onEdited(): void;
}

/** What to frame: the datamap below `vertexId`, or the whole graph without one. */
export interface GraphFocus {
  vertexId?: string;
}

/** Messages the webview posts to the host. */
type WebviewMessage =
  | { type: 'ready' }
  | { type: 'rendered'; nodeCount: number }
  | { type: 'addAttribute'; vertexId: string }
  | { type: 'addLinkedAttribute'; vertexId: string }
  | { type: 'editAttribute'; toId: string; name: string }
  | { type: 'deleteAttribute'; parentId: string; name: string; toId: string; asLink: boolean }
  | { type: 'openReference'; uri: string; line: number }
  | { type: 'openTarget'; nodeId: string; index: number };

/**
 * Editor-area webview showing the active project's datamap as an interactive
 * graph (React Flow, bundled to `dist/datamapGraphWebview.{js,css}`). The host
 * owns the data and runs every edit through the existing datamap operations;
 * the webview only renders and posts intents.
 */
export class DatamapGraphPanel {
  public static readonly viewType = 'soarDatamapGraph';
  private static current: DatamapGraphPanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private readonly parser = new SoarParser();
  private readonly docCache = new Map<string, { mtimeMs: number; doc: SoarDocument }>();
  private ready = false;
  private lastGraph: DatamapGraph | null = null;
  private usageToken = 0;
  private pendingFocus: GraphFocus | undefined;
  private resolveRendered: (nodeCount: number) => void = () => undefined;

  /**
   * Resolves with the number of vertices once the webview has drawn its first graph,
   * or with 0 if the panel is closed before that.
   */
  readonly rendered = new Promise<number>(resolve => {
    this.resolveRendered = resolve;
  });

  /** Open (or reveal) the graph; `focus` moves the viewport, otherwise it is left as it is. */
  static show(
    extensionUri: vscode.Uri,
    host: DatamapGraphHost,
    focus?: GraphFocus
  ): DatamapGraphPanel {
    const open = DatamapGraphPanel.current;
    if (open) {
      // No column: stay where the panel is. `Beside` would move it (and reload the webview)
      // whenever the graph itself is the active editor.
      open.panel.reveal();
      open.pendingFocus = focus;
      open.refresh();
      return open;
    }
    const panel = vscode.window.createWebviewPanel(
      DatamapGraphPanel.viewType,
      'Soar Datamap',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
      }
    );
    DatamapGraphPanel.current = new DatamapGraphPanel(panel, extensionUri, host);
    DatamapGraphPanel.current.pendingFocus = focus;
    return DatamapGraphPanel.current;
  }

  /** Re-send the graph (and usage) to an open panel (no-op when closed). */
  static refreshIfOpen(): void {
    DatamapGraphPanel.current?.refresh();
  }

  /** Recompute only the rule-usage overlay, e.g. after a `.soar` file was saved. */
  static refreshUsageIfOpen(): void {
    void DatamapGraphPanel.current?.refreshUsage();
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly extensionUri: vscode.Uri,
    private readonly host: DatamapGraphHost
  ) {
    panel.webview.html = this.renderHtml();
    panel.webview.onDidReceiveMessage(
      (msg: WebviewMessage) => void this.handleMessage(msg),
      undefined,
      this.disposables
    );
    panel.onDidDispose(() => this.dispose(), undefined, this.disposables);
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration(e => {
        if (this.ready && affectsGraphViewSettings(e)) {
          void this.panel.webview.postMessage(graphViewSettingsMessage());
        }
      })
    );
  }

  refresh(): void {
    if (!this.ready) {
      return;
    }
    const context = this.host.getContext();
    void this.panel.webview.postMessage(graphViewSettingsMessage());
    this.lastGraph = context ? buildDatamapGraph(context) : null;
    void this.panel.webview.postMessage({ type: 'graph', graph: this.lastGraph });
    if (this.pendingFocus) {
      void this.panel.webview.postMessage({ type: 'focus', nodeId: this.pendingFocus.vertexId });
      this.pendingFocus = undefined;
    }
    void this.refreshUsage();
  }

  private async refreshUsage(): Promise<void> {
    if (!this.ready) {
      return;
    }
    const token = ++this.usageToken;
    const context = this.host.getContext();
    let usage = null;
    if (context) {
      try {
        const files = await ProjectSync.collectExistingSoarFiles(context);
        const docs = await Promise.all(files.map(file => this.parseCached(file)));
        usage = buildGraphUsage(context.project, context.datamapIndex, docs);
      } catch (error) {
        console.error('Failed to compute datamap rule usage:', error);
      }
    }
    if (token === this.usageToken) {
      void this.panel.webview.postMessage({ type: 'usage', usage });
    }
  }

  /** Parse a `.soar` file, reusing the previous parse while its mtime is unchanged. */
  private async parseCached(file: string): Promise<SoarDocument> {
    const { mtimeMs } = await fs.promises.stat(file);
    const cached = this.docCache.get(file);
    if (cached && cached.mtimeMs === mtimeMs) {
      return cached.doc;
    }
    const doc = this.parser.parse(file, await fs.promises.readFile(file, 'utf8'), 0);
    this.docCache.set(file, { mtimeMs, doc });
    return doc;
  }

  private async handleMessage(msg: WebviewMessage): Promise<void> {
    if (msg.type === 'ready') {
      this.ready = true;
      this.refresh();
      return;
    }
    if (msg.type === 'rendered') {
      this.resolveRendered(msg.nodeCount);
      return;
    }
    if (msg.type === 'openReference') {
      const uri = msg.uri.startsWith('file:')
        ? vscode.Uri.parse(msg.uri)
        : vscode.Uri.file(msg.uri);
      const position = new vscode.Position(msg.line, 0);
      await vscode.window.showTextDocument(uri, {
        viewColumn: vscode.ViewColumn.One,
        selection: new vscode.Range(position, position),
      });
      return;
    }

    if (msg.type === 'openTarget') {
      await this.openTarget(msg.nodeId, msg.index);
      return;
    }

    const context = this.host.getContext();
    if (!context) {
      vscode.window.showWarningMessage('No datamap loaded');
      return;
    }
    let changed = false;
    switch (msg.type) {
      case 'addAttribute':
        changed = await DatamapOperationsUi.addAttribute(context, msg.vertexId);
        break;
      case 'addLinkedAttribute':
        changed = await DatamapOperationsUi.addLinkedAttribute(context, msg.vertexId);
        break;
      case 'editAttribute':
        changed = await DatamapOperationsUi.editAttribute(context, msg.toId, msg.name);
        break;
      case 'deleteAttribute':
        // Link edges (and dangling ones) only lose the edge; owned attributes delete the subtree.
        changed = msg.asLink
          ? await DatamapOperationsUi.removeLinkedAttribute(context, {
              parentId: msg.parentId,
              edgeName: msg.name,
              targetId: msg.toId,
            })
          : await DatamapOperationsUi.deleteAttribute(context, msg.toId, msg.name);
        break;
    }
    if (changed) {
      this.host.onEdited();
    }
  }

  /**
   * Open a file / reveal a folder associated with a vertex. The webview only sends
   * (nodeId, index); the path comes from the host's own graph, never from the webview.
   */
  private async openTarget(nodeId: string, index: number): Promise<void> {
    const target = this.lastGraph?.nodes.find(n => n.id === nodeId)?.targets[index];
    if (!target) {
      return;
    }
    const uri = vscode.Uri.file(target.path);
    try {
      await vscode.workspace.fs.stat(uri);
    } catch {
      vscode.window.showWarningMessage(`Does not exist on disk: ${target.path}`);
      return;
    }
    if (target.kind === 'folder') {
      await vscode.commands.executeCommand('revealInExplorer', uri);
    } else {
      await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.One });
    }
  }

  private dispose(): void {
    DatamapGraphPanel.current = undefined;
    this.resolveRendered(0);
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
  <title>Soar Datamap</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
