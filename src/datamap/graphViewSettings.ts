import * as vscode from 'vscode';

/** Webview-facing graph settings (`soar-dev-tools.graph.*`), shared by the datamap and working-memory panels. */
export function graphViewSettingsMessage(): {
  type: 'settings';
  showRuleUsage: boolean;
  tidyEdges: boolean;
} {
  const config = vscode.workspace.getConfiguration('soar-dev-tools.graph');
  return {
    type: 'settings',
    showRuleUsage: config.get<boolean>('showRuleUsage', true),
    tidyEdges: config.get<boolean>('tidyEdges', true),
  };
}

export function affectsGraphViewSettings(e: vscode.ConfigurationChangeEvent): boolean {
  return e.affectsConfiguration('soar-dev-tools.graph');
}
