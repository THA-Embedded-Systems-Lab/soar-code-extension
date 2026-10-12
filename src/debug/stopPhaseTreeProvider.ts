import * as vscode from 'vscode';

const STOP_PHASES = ['input', 'propose', 'decision', 'apply', 'output'] as const;
export const ALL_STOP_PHASES = STOP_PHASES;
export type StopPhase = (typeof STOP_PHASES)[number];

export function parseStopPhaseText(output: string | undefined): StopPhase | undefined {
  if (!output) {
    return undefined;
  }

  const normalized = output.trim().toLowerCase();
  const match = /stop\s+before\s+(input|propose|decision|apply|output)/i.exec(normalized);
  if (!match || !match[1]) {
    return undefined;
  }

  return match[1] as StopPhase;
}

export class StopPhaseTreeItem extends vscode.TreeItem {
  public constructor(
    public readonly phase: StopPhase,
    /** The user's "stop before" choice (soar stop-phase). */
    public readonly isStopPhase: boolean,
    /** The phase the agent is in / about to execute (set by the kernel's phase events). */
    public readonly isCurrent: boolean
  ) {
    super(phase, vscode.TreeItemCollapsibleState.None);

    // Stable id: lets TreeView.reveal() find the item again after a refresh.
    this.id = phase;
    this.contextValue = 'stop-phase-item';
    const tags = [isCurrent ? '● current' : undefined, isStopPhase ? 'stop before' : undefined];
    this.description = tags.filter(Boolean).join(' · ') || undefined;
    this.iconPath = isCurrent
      ? new vscode.ThemeIcon('debug-stackframe', new vscode.ThemeColor('charts.yellow'))
      : isStopPhase
        ? new vscode.ThemeIcon('debug-breakpoint', new vscode.ThemeColor('charts.red'))
        : new vscode.ThemeIcon('circle-outline');
    this.command = {
      command: 'soar.setStopPhase',
      title: 'Set Stop Phase',
      arguments: [phase],
    };
    this.tooltip = `Set Soar stop phase to '${phase}'${isCurrent ? ' (the agent is here now)' : ''}`;
  }
}

export class StopPhaseTreeProvider implements vscode.TreeDataProvider<StopPhaseTreeItem> {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<
    StopPhaseTreeItem | undefined | null | void
  >();
  public readonly onDidChangeTreeData = this.onDidChangeEmitter.event;

  private selectedPhase: StopPhase = 'apply';
  private currentPhase: StopPhase | undefined;

  public refresh(): void {
    this.onDidChangeEmitter.fire();
  }

  public getSelectedPhase(): StopPhase {
    return this.selectedPhase;
  }

  public getCurrentPhase(): StopPhase | undefined {
    return this.currentPhase;
  }

  /** Set by the debug adapter's phase events; independent of the user's stop phase. */
  public setCurrentPhase(phase: StopPhase | undefined): void {
    if (phase !== this.currentPhase) {
      this.currentPhase = phase;
      this.refresh();
    }
  }

  public setSelectedPhase(phase: StopPhase): void {
    this.selectedPhase = phase;
    this.refresh();
  }

  /** Flat list; required so the active phase can be revealed (selected) in the tree view. */
  public getParent(): undefined {
    return undefined;
  }

  public itemFor(phase: StopPhase): StopPhaseTreeItem {
    return new StopPhaseTreeItem(phase, phase === this.selectedPhase, phase === this.currentPhase);
  }

  public getTreeItem(element: StopPhaseTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(): Thenable<StopPhaseTreeItem[]> {
    return Promise.resolve(STOP_PHASES.map(phase => this.itemFor(phase)));
  }
}
