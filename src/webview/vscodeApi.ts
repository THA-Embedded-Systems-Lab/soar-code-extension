/** The one `acquireVsCodeApi()` call of a webview bundle (VS Code allows only one per page). */

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();

export const post = (message: unknown): void => vscode.postMessage(message);
