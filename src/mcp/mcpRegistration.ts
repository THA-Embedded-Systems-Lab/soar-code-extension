import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const SOAR_MCP_SERVER_KEY = 'soar';
const SERVER_SCRIPT = path.join('dist', 'mcpServer.js');
const CLAUDE_CONFIG = '.mcp.json';
const VSCODE_CONFIG = path.join('.vscode', 'mcp.json');
// Claude Code expands `${CLAUDE_PROJECT_DIR:-default}` in `.mcp.json`.
const CLAUDE_WORKSPACE_PLACEHOLDER = '${CLAUDE_PROJECT_DIR:-.}';
const WORKSPACE_ENV = 'SOAR_MCP_WORKSPACE';
// Makes the editor's Electron binary (process.execPath) run as plain Node.js.
const RUN_AS_NODE_ENV = 'ELECTRON_RUN_AS_NODE';

type McpServerSpec = { command: string; args?: string[]; env?: Record<string, string> };
type McpConfigFile = {
  servers?: Record<string, McpServerSpec>;
  mcpServers?: Record<string, McpServerSpec>;
};

/** A `soar` MCP entry, written by "Setup MCP Server", that no longer fits this install. */
export interface OutdatedMcpEntry {
  /** Config file, relative to the workspace folder. */
  file: string;
  /** Extension install folder the entry starts the server from, e.g. `<publisher>.soar-dev-tools-0.9.0`. */
  installFolder: string;
  message: string;
}

/**
 * VS Code gets the server from the extension itself, so it always runs the installed version
 * on the editor's own Node.js; nothing is written to the workspace.
 */
export function registerMcpServerProvider(context: vscode.ExtensionContext): void {
  const script = path.join(context.extensionPath, SERVER_SCRIPT);
  const version = String(context.extension.packageJSON.version);
  const changed = new vscode.EventEmitter<void>();
  context.subscriptions.push(
    changed,
    vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()),
    vscode.lm.registerMcpServerDefinitionProvider(SOAR_MCP_SERVER_KEY, {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: () => {
        const folders = vscode.workspace.workspaceFolders ?? [];
        return folders.map(
          folder =>
            new vscode.McpStdioServerDefinition(
              folders.length > 1 ? `Soar (${folder.name})` : 'Soar',
              process.execPath,
              [script],
              { [WORKSPACE_ENV]: folder.uri.fsPath, [RUN_AS_NODE_ENV]: '1' },
              version
            )
        );
      },
    })
  );
}

/** Claude Code reads only `.mcp.json`, so "Setup MCP Server" writes the entry there. */
export async function ensureWorkspaceMcpRegistration(
  extensionPath: string,
  extensionId: string
): Promise<void> {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    registerForClaudeCode(folder.uri.fsPath, extensionPath, extensionId);
  }
}

/**
 * Writes the `soar` entry into `<folder>/.mcp.json` and removes the one an earlier version wrote
 * into `.vscode/mcp.json` (VS Code would otherwise start the server twice).
 */
export function registerForClaudeCode(
  folderPath: string,
  extensionPath: string,
  extensionId: string
): void {
  const claudePath = path.join(folderPath, CLAUDE_CONFIG);
  const claude = readConfig(claudePath);
  writeConfig(claudePath, {
    ...claude,
    mcpServers: {
      ...claude.mcpServers,
      [SOAR_MCP_SERVER_KEY]: {
        command: 'node',
        args: [path.join(extensionPath, SERVER_SCRIPT)],
        env: { [WORKSPACE_ENV]: CLAUDE_WORKSPACE_PLACEHOLDER },
      },
    },
  });

  const vscodePath = path.join(folderPath, VSCODE_CONFIG);
  // VS Code allows comments in mcp.json; such a file is left as it is.
  const vscodeConfig = tryReadConfig(vscodePath);
  const servers = { ...vscodeConfig?.servers };
  if (vscodeConfig && installFolderOf(servers[SOAR_MCP_SERVER_KEY], extensionId)) {
    delete servers[SOAR_MCP_SERVER_KEY];
    writeConfig(vscodePath, { ...vscodeConfig, servers });
  }
}

/**
 * `soar` entries that start the server from an install of this extension other than
 * `extensionPath` (`.mcp.json`), or that VS Code no longer needs (`.vscode/mcp.json`).
 * Entries pointing elsewhere (e.g. a development build) are left alone.
 */
export function findOutdatedMcpEntries(
  folderPath: string,
  extensionPath: string,
  extensionId: string
): OutdatedMcpEntry[] {
  const current = path.basename(extensionPath);
  const entries: OutdatedMcpEntry[] = [];

  const claudeFolder = installFolderOf(
    tryReadConfig(path.join(folderPath, CLAUDE_CONFIG))?.mcpServers?.[SOAR_MCP_SERVER_KEY],
    extensionId
  );
  if (claudeFolder && claudeFolder.toLowerCase() !== current.toLowerCase()) {
    entries.push({
      file: CLAUDE_CONFIG,
      installFolder: claudeFolder,
      message: `${CLAUDE_CONFIG} starts the Soar MCP server from ${claudeFolder}, not from the installed ${current}.`,
    });
  }

  const vscodeFolder = installFolderOf(
    tryReadConfig(path.join(folderPath, VSCODE_CONFIG))?.servers?.[SOAR_MCP_SERVER_KEY],
    extensionId
  );
  if (vscodeFolder) {
    entries.push({
      file: VSCODE_CONFIG,
      installFolder: vscodeFolder,
      message: `${VSCODE_CONFIG} still registers the Soar MCP server (${vscodeFolder}); VS Code now gets it from the extension.`,
    });
  }
  return entries;
}

/** Warns once at activation; updating stays a user action ("Setup MCP Server"). */
export async function warnAboutOutdatedMcpRegistration(
  context: vscode.ExtensionContext
): Promise<void> {
  const entries = (vscode.workspace.workspaceFolders ?? []).flatMap(folder =>
    findOutdatedMcpEntries(folder.uri.fsPath, context.extensionPath, context.extension.id)
  );
  if (entries.length === 0) {
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    `${entries.map(entry => entry.message).join(' ')} Update the registration?`,
    'Update'
  );
  if (choice === 'Update') {
    await vscode.commands.executeCommand('soar.setupMcpServer');
  }
}

/** The install folder (`<extensionId>-<version>[-<platform>]`) an entry runs `dist/mcpServer.js` from. */
function installFolderOf(spec: McpServerSpec | undefined, extensionId: string): string | undefined {
  const script = spec?.args?.[0];
  if (typeof script !== 'string' || path.basename(script) !== 'mcpServer.js') {
    return undefined;
  }
  const dist = path.dirname(script);
  const folder = path.basename(path.dirname(dist));
  return path.basename(dist) === 'dist' &&
    folder.toLowerCase().startsWith(`${extensionId.toLowerCase()}-`)
    ? folder
    : undefined;
}

function tryReadConfig(file: string): McpConfigFile | undefined {
  try {
    return readConfig(file);
  } catch {
    return undefined;
  }
}

/** Missing file → `{}`; unparsable file → error, so it is never overwritten. */
function readConfig(file: string): McpConfigFile {
  if (!fs.existsSync(file)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as McpConfigFile;
  } catch (error) {
    throw new Error(
      `${file} is not valid JSON, so it was left unchanged: ${(error as Error).message}`
    );
  }
}

function writeConfig(file: string, config: McpConfigFile): void {
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', 'utf-8');
}
