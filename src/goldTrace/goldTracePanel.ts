import * as vscode from 'vscode';
import {
  affectsGraphViewSettings,
  graphViewSettingsMessage,
} from '../datamap/graphViewSettings.js';
import { GoldHelper, spawnCommand } from './goldHelper.js';
import {
  buildGoldGraph,
  elementForRow,
  landingOf,
  marksFor,
  nodeOfRow,
  type GoldItemSummary,
  type GoldItemView,
  type GoldMemory,
  type GoldTimeline,
  type GoldView,
} from './goldMarks.js';

/** What the webview asks for (`src/webview/goldTraceWebview.tsx`). */
type FromWebview =
  | { type: 'ready' }
  | { type: 'selectItem'; id: string }
  | { type: 'selectView'; view: GoldView }
  | { type: 'setSmem'; on: boolean }
  | { type: 'rowSelected'; rowId: string | null }
  | { type: 'rowAction'; action: string; rowId: string; ref?: string }
  | { type: 'elementAction'; action: 'remove' | 'key' | 'unkey'; identity: string }
  | { type: 'focusElement'; identity: string }
  | { type: 'group'; identities: string[]; fact: string; key: boolean | null }
  | { type: 'ungroup'; identities: string[] }
  | { type: 'addElement'; element: Record<string, unknown>; key: boolean }
  | { type: 'addToFact'; element: Record<string, unknown>; fact: string }
  | { type: 'replaceElement'; identity: string; element: Record<string, unknown> }
  | { type: 'searchRules'; query: string }
  | { type: 'searchDatamap'; query: string }
  | { type: 'openRule'; name: string }
  | { type: 'refresh' };

interface RulesResult {
  path: string;
  total: number;
  rules: { name: string; body: string; line: number | null; count?: number }[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Editor-area webview to view and edit the gold traces of explainable-soar-agents' test set on
 * the agents' snapshots: working memory now, every episode (the episode bar) and semantic
 * memory, drawn by the graph canvas with the gold trace's marks. A helper process
 * (`soar-dev-tools.goldViewer.command`, run in the workspace folder) reads the snapshots with
 * Soar and changes the items file through the repository's `scripts/gold.py`; the agent never runs.
 */
export class GoldTracePanel {
  public static readonly viewType = 'soarGoldTrace';
  private static current: GoldTracePanel | undefined;

  private readonly disposables: vscode.Disposable[] = [];
  private readonly helper: GoldHelper;
  /** Requests run one after the other, so that a slow answer never overtakes a later one. */
  private queue: Promise<void> = Promise.resolve();
  private item: GoldItemView | undefined;
  private memory: GoldMemory | undefined;
  private readonly memories = new Map<string, GoldMemory>();
  private view: GoldView = 'now';
  private smem = true;
  private focusSeq = 0;

  static show(extensionUri: vscode.Uri, output: vscode.OutputChannel): GoldTracePanel {
    if (GoldTracePanel.current) {
      GoldTracePanel.current.panel.reveal();
      return GoldTracePanel.current;
    }
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const panel = vscode.window.createWebviewPanel(
      GoldTracePanel.viewType,
      'Gold Trace Viewer',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
      }
    );
    GoldTracePanel.current = new GoldTracePanel(panel, extensionUri, output, folder);
    return GoldTracePanel.current;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly extensionUri: vscode.Uri,
    private readonly output: vscode.OutputChannel,
    folder: string | undefined
  ) {
    const command = vscode.workspace
      .getConfiguration('soar-dev-tools.goldViewer')
      .get<string>('command', 'uv run python scripts/gold_viewer.py');
    this.helper = new GoldHelper(spawnCommand(command, folder ?? process.cwd()), text =>
      this.output.append(text)
    );
    this.panel.webview.html = this.renderHtml();
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    this.panel.webview.onDidReceiveMessage(
      (message: FromWebview) => this.enqueue(() => this.handle(message)),
      null,
      this.disposables
    );
    vscode.workspace.onDidChangeConfiguration(
      e => {
        if (affectsGraphViewSettings(e)) {
          this.post(graphViewSettingsMessage());
        }
      },
      null,
      this.disposables
    );
    if (!folder) {
      this.post({
        type: 'status',
        error: 'Open the explainable-soar-agents repository as a folder.',
      });
    }
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(async () => {
      try {
        await task();
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        this.output.appendLine(`gold trace viewer: ${text}`);
        this.post({ type: 'status', error: text });
      } finally {
        this.post({ type: 'status', busy: null });
      }
    });
  }

  private request<T>(
    method: string,
    params: Record<string, unknown> = {},
    busy?: string
  ): Promise<T> {
    if (busy) {
      this.post({ type: 'status', busy });
    }
    return this.helper.request<T>(method, params);
  }

  private async handle(message: FromWebview): Promise<void> {
    switch (message.type) {
      case 'ready':
        return this.start();
      case 'selectItem':
        return this.selectItem(message.id);
      case 'selectView':
        return this.showView(message.view);
      case 'setSmem':
        this.smem = message.on;
        return this.showView(this.view);
      case 'rowSelected':
        return this.rowSelected(message.rowId);
      case 'rowAction':
        return this.rowAction(message.action, message.rowId, message.ref);
      case 'elementAction':
        if (message.action === 'remove') {
          return this.edit('remove', { identity: message.identity }, 'deleted');
        }
        return this.edit(
          'set_key',
          { identity: message.identity, key: message.action === 'key' },
          message.action === 'key' ? 'now a key element' : 'no longer a key element'
        );
      case 'focusElement':
        return this.focusElement(message.identity);
      case 'group':
        return this.edit(
          'label',
          { identities: message.identities, fact: message.fact, key: message.key },
          `grouped as the fact ${message.fact}`
        );
      case 'ungroup':
        return this.edit(
          'label',
          { identities: message.identities, fact: null },
          'out of their facts'
        );
      case 'addElement':
        return this.edit(
          'add',
          { element: message.element, key: message.key },
          message.key ? 'added as a key element' : 'added'
        );
      case 'addToFact':
        return this.edit(
          'add_to_fact',
          { element: message.element, fact: message.fact },
          `a form of the fact ${message.fact}`
        );
      case 'replaceElement':
        return this.edit(
          'replace',
          { identity: message.identity, element: message.element },
          'replaced'
        );
      case 'searchRules':
        return this.searchRules(message.query);
      case 'searchDatamap': {
        if (!this.item) {
          return;
        }
        const result = await this.request('datamap', {
          agent: this.item.agent,
          query: message.query,
        });
        this.post({ type: 'datamap', result });
        return;
      }
      case 'openRule':
        return this.openRule(message.name);
      case 'refresh':
        this.memories.clear();
        return this.item ? this.selectItem(this.item.id) : this.start();
    }
  }

  private async start(): Promise<void> {
    this.post(graphViewSettingsMessage());
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the helper's JSON keys
    const info = await this.request<{ soar_found: boolean; soar: string; why_not: string | null }>(
      'info',
      {},
      'Starting the helper…'
    );
    const [items, schema] = await Promise.all([
      this.request<GoldItemSummary[]>('items'),
      this.request('schema'),
    ]);
    this.post({ type: 'init', info, items, schema, smem: this.smem });
    if (!info.soar_found) {
      this.post({ type: 'status', error: `No Soar at ${info.soar}: build it first.` });
      return;
    }
    const first = this.item?.id ?? items.find(i => i.elements > 0)?.id;
    if (first) {
      await this.selectItem(first);
    }
  }

  private async selectItem(id: string): Promise<void> {
    const item = await this.request<GoldItemView>('item', { id }, `Loading ${id}…`);
    const agentChanged = item.agent !== this.item?.agent;
    this.item = item;
    this.post({ type: 'item', item });
    await this.postTimeline();
    // Open where the trace is: its strongest element in view, else its strongest episode.
    const { view, row, node } = landingOf(item.gold, agentChanged ? 'now' : this.view, this.smem);
    await this.showView(view, row || node ? { row, node } : undefined);
  }

  private async postTimeline(): Promise<void> {
    if (!this.item) {
      return;
    }
    const timeline = await this.request<GoldTimeline>('timeline', {
      agent: this.item.agent,
      item: this.item.id,
    });
    this.post({ type: 'timeline', timeline });
  }

  private async loadMemory(view: GoldView): Promise<GoldMemory> {
    const agent = this.item!.agent;
    const key = `${agent}|${view}`;
    let memory = this.memories.get(key);
    if (!memory) {
      memory = await this.request<GoldMemory>(
        'memory',
        { agent, view },
        view === 'now' ? `Reading ${agent}…` : `Reading episode ${view}…`
      );
      this.memories.set(key, memory);
    }
    return memory;
  }

  private async showView(view: GoldView, focus?: { row?: string; node?: string }): Promise<void> {
    if (!this.item) {
      return;
    }
    const memory = await this.loadMemory(view);
    this.view = view;
    this.memory = memory;
    const graph = buildGoldGraph(memory, this.smem);
    const marks = marksFor(this.item.gold, view, this.smem);
    const nodeId = focus?.node ?? (focus?.row ? nodeOfRow(focus.row) : undefined);
    this.post({
      type: 'graph',
      graph,
      marks,
      view,
      smem: this.smem,
      hasSmem: memory.ltis.length > 0,
      episodes: memory.episodes,
      cycle: memory.cycle,
      focus: nodeId ? { nodeId, rowId: focus?.row, seq: ++this.focusSeq } : null,
    });
    const n = view === 'now' ? memory.cycle : view;
    const decisions = await this.request('cycle', { agent: this.item.agent, n });
    this.post({ type: 'cycle', n, decisions });
  }

  private async rowSelected(rowId: string | null): Promise<void> {
    if (!rowId || !this.memory || !this.item) {
      return;
    }
    const element = elementForRow(this.memory, rowId);
    if (!element) {
      return;
    }
    this.post({ type: 'prefill', element });
    if (element.type === 'wme') {
      const prefs = await this.request('prefs', {
        agent: this.item.agent,
        id: element.id,
        attr: element.attr,
      });
      this.post({ type: 'prefs', slot: `(${element.id} ^${element.attr})`, prefs });
    }
  }

  private async rowAction(action: string, rowId: string, ref?: string): Promise<void> {
    if (action === 'remove' && ref) {
      return this.edit('remove', { identity: ref }, 'deleted');
    }
    if ((action === 'key' || action === 'unkey') && ref) {
      return this.edit(
        'set_key',
        { identity: ref, key: action === 'key' },
        action === 'key' ? 'now a key element' : 'no longer a key element'
      );
    }
    if (action === 'add-key' || action === 'add-support') {
      const element = this.memory ? elementForRow(this.memory, rowId) : null;
      if (!element) {
        throw new Error('this row is no element of memory');
      }
      const key = action === 'add-key';
      return this.edit('add', { element, key }, key ? 'added as a key element' : 'added');
    }
  }

  /** A change of the item's gold trace through the helper; then the view shows it. */
  private async edit(method: string, params: Record<string, unknown>, done: string): Promise<void> {
    if (!this.item) {
      return;
    }
    const item = await this.request<GoldItemView>(
      method,
      { item: this.item.id, ...params },
      'Changing the gold trace…'
    );
    this.item = item;
    this.post({ type: 'item', item });
    this.post({ type: 'marks', marks: marksFor(item.gold, this.view, this.smem) });
    this.post({ type: 'status', done: `${item.id}: ${done}` });
    await this.postTimeline();
  }

  private async focusElement(identity: string): Promise<void> {
    const g = this.item?.gold.find(e => e.identity === identity);
    if (!g || !this.memory) {
      return;
    }
    const t = g.target;
    const focus = { row: t.row, node: t.node };
    switch (t.view) {
      case 'now':
        return this.showView('now', focus);
      case 'episode': {
        const inStretch =
          typeof this.view === 'number' &&
          this.view >= (t.first ?? 0) &&
          this.view <= (t.last ?? Infinity);
        return this.showView(inStretch ? this.view : t.episode!, focus);
      }
      case 'smem':
        this.smem = true;
        return this.showView(this.view, focus);
      case 'cycle':
        return this.showView(t.cycle! <= this.memory.episodes ? t.cycle! : 'now');
      case 'rule':
        return this.openRule(t.rule!);
      default:
        this.post({ type: 'status', done: 'shown in the list only' });
    }
  }

  private async searchRules(query: string): Promise<void> {
    if (!this.item) {
      return;
    }
    const result = await this.request<RulesResult>('rules', { agent: this.item.agent, query });
    this.post({ type: 'rules', result });
  }

  private async openRule(name: string): Promise<void> {
    if (!this.item) {
      return;
    }
    const result = await this.request<RulesResult>('rules', {
      agent: this.item.agent,
      query: name,
    });
    const rule = result.rules.find(r => r.name === name);
    if (!rule?.line) {
      this.post({
        type: 'status',
        error: `${name} is not in the snapshot's rules.soar (a justification?)`,
      });
      return;
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(result.path));
    const position = new vscode.Position(rule.line - 1, 0);
    await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.Beside,
      preserveFocus: true,
      selection: new vscode.Range(position, position),
    });
  }

  private post(message: unknown): void {
    void this.panel.webview.postMessage(message);
  }

  private dispose(): void {
    GoldTracePanel.current = undefined;
    this.helper.dispose();
    this.disposables.forEach(d => d.dispose());
    this.disposables.length = 0;
  }

  private renderHtml(): string {
    const webview = this.panel.webview;
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'goldTraceWebview.js')
    );
    const styles = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'goldTraceWebview.css')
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
  <title>${escapeHtml('Gold Trace Viewer')}</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
