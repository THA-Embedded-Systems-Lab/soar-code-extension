import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ProjectLoader } from './server/projectLoader.js';
import { findEntryScript, findLoaderScript } from './layout/layoutPaths.js';
import { WorkingMemoryPanel } from './debug/workingMemoryPanel.js';
import { platformSettingSuffix } from './debug/soarProcessLauncher.js';
import * as lspClient from './client/lspClient.js';
import { DatamapTreeProvider, DatamapTreeItem } from './datamap/datamapTreeProvider.js';
import { SoarSearchViewProvider } from './soarSearchViewProvider.js';
import { DatamapGraphPanel, GraphFocus } from './datamap/datamapGraphPanel.js';
import { DatamapValidator } from './datamap/datamapValidator.js';
import { createDiagnostics } from './datamap/datamapDiagnostics.js';
import { DatamapMetadataCache } from './datamap/datamapMetadata.js';
import { DatamapUsageAnalyzer } from './datamap/datamapUsage.js';
import { DatamapOperationsUi } from './datamap/datamapOperationsUi.js';
import {
  LayoutTreeProvider,
  LayoutTreeItem,
  LayoutDragAndDropController,
} from './layout/layoutTreeProvider.js';
import { LayoutOperations } from './layout/layoutOperations.js';
import { ProjectSync } from './layout/projectSync.js';
import { loadSoarIgnore, isIgnoredByPatterns, SOAR_IGNORE_FILENAME } from './layout/soarIgnore.js';
import { Ignore } from 'ignore';
import { SoarParser } from './server/soarParser.js';
import { ProjectContext } from './server/visualSoarProject.js';
import { ProjectManager, SoarProjectInfo } from './projectManager.js';
import { SourceScriptAnalyzer } from './server/sourceScriptParser.js';
import { getUndoManager, resetUndoManager, UndoManager } from './layout/undoManager.js';
import {
  ensureWorkspaceMcpRegistration,
  registerMcpServerProvider,
  warnAboutOutdatedMcpRegistration,
} from './mcp/mcpRegistration.js';
import {
  ACTIVE_PROJECT_LOADER_COMMAND,
  SoarSmlDebugAdapterDescriptorFactory,
  SoarSmlDebugConfigurationProvider,
} from './debug/soarSmlDebugAdapter.js';
import {
  ALL_STOP_PHASES,
  StopPhase,
  StopPhaseTreeProvider,
  parseStopPhaseText,
} from './debug/stopPhaseTreeProvider.js';

// Global validator and diagnostics collection
let validator: DatamapValidator;
let diagnosticsCollection: vscode.DiagnosticCollection;
let datamapProviderGlobal: DatamapTreeProvider;
let layoutProviderGlobal: LayoutTreeProvider;
let parser: SoarParser;
let projectManager: ProjectManager;
let sourceScriptAnalyzer: SourceScriptAnalyzer;

// Cache for the .soarignore patterns (keyed by project root)
let soarIgnoreCache: { projectRoot: string; ig: Ignore } | null = null;

/**
 * Get the project manager instance (for testing)
 */
export function getProjectManager(): ProjectManager {
  return projectManager;
}

/**
 * Extension activation function
 * Called when the extension is activated (when a .soar file is opened)
 */
export async function activate(context: vscode.ExtensionContext) {
  console.log('Soar extension is now active');

  // Initialize project manager
  projectManager = ProjectManager.getInstance(context);
  context.subscriptions.push(projectManager);
  // Settles once startup discovery, then the latest project (re)load, is done
  let projectReady: Promise<unknown> = Promise.resolve();

  // Initialize validator and parser
  validator = new DatamapValidator();
  parser = new SoarParser();
  sourceScriptAnalyzer = new SourceScriptAnalyzer();
  diagnosticsCollection = vscode.languages.createDiagnosticCollection('soar-datamap');
  context.subscriptions.push(diagnosticsCollection);

  const debugConfigurationProvider = new SoarSmlDebugConfigurationProvider();
  const debugAdapterFactory = new SoarSmlDebugAdapterDescriptorFactory();
  context.subscriptions.push(debugConfigurationProvider);
  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('soar-sml', debugConfigurationProvider)
  );
  /**
   * The script that starts the active project's agent. Asks for a project when none is active and
   * for a file when the project has no loader script; no `sourceFile` means the user cancelled.
   */
  const resolveAgentSource = async (): Promise<{
    project?: SoarProjectInfo;
    sourceFile?: string;
  }> => {
    await projectReady;
    // Selected project first; with none selected, let the user pick one (auto-selects when
    // only one exists). The agent is loaded through <project>.soar next to its .vsa.json.
    const active =
      projectManager.getActiveProject() ?? (await projectManager.showProjectSelector());
    let sourceFile: string | undefined;
    if (active) {
      const projectDir = path.dirname(active.projectFile);
      // `<project>.soar` next to the .vsa.json loads everything; `_firstload.soar` alone does not.
      sourceFile = findLoaderScript(active.projectFile);
      try {
        if (!sourceFile) {
          const loaded = await new ProjectLoader().loadProject(active.projectFile);
          sourceFile = findEntryScript(loaded.project, projectDir);
        }
      } catch (error) {
        console.error('Failed to load project for entry script lookup:', error);
      }
      // Fallback for projects whose layout has no _firstload.soar entry.
      const sibling = path.join(projectDir, '_firstload.soar');
      if ((!sourceFile || !fs.existsSync(sourceFile)) && fs.existsSync(sibling)) {
        sourceFile = sibling;
      }
      if (sourceFile && !fs.existsSync(sourceFile)) {
        sourceFile = undefined;
      }
      if (!sourceFile) {
        vscode.window.showWarningMessage(
          `No loader script (<project>.soar) found for ${active.displayName}. Pick the file to source.`
        );
      }
    }
    if (!sourceFile) {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        openLabel: 'Source this file on Soar start',
        filters: { Soar: ['soar'] },
        defaultUri: active ? vscode.Uri.file(path.dirname(active.projectFile)) : undefined,
      });
      sourceFile = picked?.[0]?.fsPath;
    }
    return { project: active ?? undefined, sourceFile };
  };
  context.subscriptions.push(
    // Not in the Command Palette: launch configurations use it as a `${command:...}` variable.
    vscode.commands.registerCommand(
      ACTIVE_PROJECT_LOADER_COMMAND,
      async () => (await resolveAgentSource()).sourceFile
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.startAgentAndDebug', async () => {
      const executable = SoarSmlDebugConfigurationProvider.getConfiguredExecutable();
      if (!executable) {
        const suffix = platformSettingSuffix(process.platform);
        const choice = await vscode.window.showErrorMessage(
          `Soar executable not configured for this OS ("soar-dev-tools.executablePath.${suffix}").`,
          'Open Settings'
        );
        if (choice === 'Open Settings') {
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            `soar-dev-tools.executablePath.${suffix}`
          );
        }
        return;
      }

      const { project, sourceFile } = await resolveAgentSource();
      if (!sourceFile) {
        return;
      }

      await vscode.debug.startDebugging(project?.workspaceFolder, {
        type: 'soar-sml',
        request: 'launch',
        name: project ? `Soar: ${project.displayName}` : 'Soar: Start Agent',
        sourceFile,
        listen: true,
        workingMemoryViews: SoarSmlDebugConfigurationProvider.getDefaultViews(),
      });
    })
  );
  context.subscriptions.push(
    vscode.debug.registerDebugAdapterDescriptorFactory('soar-sml', debugAdapterFactory)
  );

  const stopPhaseProvider = new StopPhaseTreeProvider();
  const stopPhaseTreeView = vscode.window.createTreeView('soarStopPhase', {
    treeDataProvider: stopPhaseProvider,
    showCollapseAll: false,
  });
  context.subscriptions.push(stopPhaseTreeView);

  // Tree items cannot carry a background, so the agent's current phase (set by the kernel's phase
  // events, independent of the user's stop phase) is also selected: VS Code paints the selection
  // row, which makes it stand out in the panel.
  const highlightActivePhase = (): void => {
    const current = stopPhaseProvider.getCurrentPhase();
    if (!current) {
      return;
    }
    void Promise.resolve(
      stopPhaseTreeView.reveal(stopPhaseProvider.itemFor(current), {
        select: true,
        focus: false,
      })
    ).catch(() => undefined);
  };
  context.subscriptions.push(stopPhaseProvider.onDidChangeTreeData(() => highlightActivePhase()));
  context.subscriptions.push(
    stopPhaseTreeView.onDidChangeVisibility(e => {
      if (e.visible) {
        highlightActivePhase();
      }
    }),
    // Re-read the kernel's stop phase on every stop (it can be changed from the debug console).
    vscode.debug.onDidReceiveDebugSessionCustomEvent(event => {
      if (event.session.type !== 'soar-sml') {
        return;
      }
      if (event.event === 'soarWorkingMemoryChanged') {
        void syncStopPhaseFromDebugSession();
      } else if (event.event === 'soarPhaseChanged') {
        const phase = event.body?.phase;
        stopPhaseProvider.setCurrentPhase(
          ALL_STOP_PHASES.includes(phase) ? (phase as StopPhase) : undefined
        );
      }
    })
  );

  const syncStopPhaseFromDebugSession = async (): Promise<void> => {
    const session = vscode.debug.activeDebugSession;
    if (!session || session.type !== 'soar-sml') {
      return;
    }

    try {
      const response = (await session.customRequest('evaluate', {
        expression: 'soar stop-phase',
        context: 'repl',
      })) as { result?: string };

      const parsedPhase = parseStopPhaseText(response?.result);
      if (parsedPhase) {
        stopPhaseProvider.setSelectedPhase(parsedPhase);
      }
    } catch {
      // Keep existing selection if sync fails
    }
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.setStopPhase', async (phase: StopPhase) => {
      const session = vscode.debug.activeDebugSession;
      if (!session || session.type !== 'soar-sml') {
        vscode.window.showWarningMessage(
          'No active Soar SML debug session. Start debugging before setting stop phase.'
        );
        return;
      }

      const commandText = `soar stop-phase ${phase}`;

      try {
        const response = (await session.customRequest('evaluate', {
          expression: commandText,
          context: 'repl',
        })) as { result?: string };

        const parsedPhase = parseStopPhaseText(response?.result);
        stopPhaseProvider.setSelectedPhase(parsedPhase ?? phase);
        const details = response?.result?.trim();
        if (details && details.length > 0) {
          vscode.window.showInformationMessage(`Stop phase set to '${phase}': ${details}`);
        } else {
          vscode.window.showInformationMessage(`Stop phase set to '${phase}'.`);
        }
      } catch (error: any) {
        vscode.window.showErrorMessage(
          `Failed to set stop phase '${phase}': ${error?.message ?? String(error)}`
        );
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.refreshStopPhaseView', async () => {
      await syncStopPhaseFromDebugSession();
      stopPhaseProvider.refresh();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.setVariableViewDepth', async () => {
      const session = vscode.debug.activeDebugSession;
      if (!session || session.type !== 'soar-sml') {
        vscode.window.showWarningMessage(
          'No active Soar SML debug session. Start debugging before setting variable depth.'
        );
        return;
      }

      const configuredDepth =
        typeof session.configuration?.printDepth === 'number' &&
        Number.isFinite(session.configuration.printDepth)
          ? Math.max(0, Math.floor(session.configuration.printDepth))
          : 2;

      const input = await vscode.window.showInputBox({
        prompt: 'Set Variables view depth (-d)',
        placeHolder: 'Enter a non-negative integer (e.g. 2)',
        value: String(configuredDepth),
        validateInput: value => {
          const parsed = Number(value);
          if (!Number.isFinite(parsed) || parsed < 0 || Math.floor(parsed) !== parsed) {
            return 'Depth must be a non-negative integer.';
          }
          return undefined;
        },
      });

      if (input === undefined) {
        return;
      }

      const depth = Math.max(0, Math.floor(Number(input)));
      try {
        const response = (await session.customRequest('soarSetVariablesDepth', {
          depth,
        })) as { depth?: number };
        const effectiveDepth =
          typeof response?.depth === 'number' && Number.isFinite(response.depth)
            ? response.depth
            : depth;
        vscode.window.showInformationMessage(`Variables depth set to ${effectiveDepth}.`);
      } catch (error: any) {
        vscode.window.showErrorMessage(
          `Failed to set variables depth: ${error?.message ?? String(error)}`
        );
      }
    })
  );

  context.subscriptions.push(
    vscode.debug.onDidStartDebugSession(async session => {
      if (session.type === 'soar-sml') {
        await syncStopPhaseFromDebugSession();
      }
      stopPhaseProvider.refresh();
    })
  );

  context.subscriptions.push(
    vscode.debug.onDidTerminateDebugSession(() => {
      stopPhaseProvider.setCurrentPhase(undefined);
      stopPhaseProvider.refresh();
    })
  );

  registerMcpServerProvider(context);
  void warnAboutOutdatedMcpRegistration(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.setupMcpServer', async () => {
      try {
        await ensureWorkspaceMcpRegistration(context.extensionPath, context.extension.id);
        vscode.window.showInformationMessage(
          'Soar MCP server registered in .mcp.json for Claude Code. VS Code starts it without setup.'
        );
      } catch (error: any) {
        vscode.window.showErrorMessage(`Failed to configure Soar MCP server: ${error.message}`);
      }
    })
  );

  // Initialize LSP client (Phase 3)
  // Wait for the LSP client to be fully initialized before continuing
  await lspClient.activate(context);

  // Register restart language server command
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.restartLanguageServer', async () => {
      vscode.window.showInformationMessage('Restarting Soar Language Server...');
      await lspClient.restart();
      vscode.window.showInformationMessage('Soar Language Server restarted');
    })
  );

  // Register create project command
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.createProject', async () => {
      const { ProjectCreator: projectCreator } = await import('./layout/projectCreator.js');

      // Get directory from user
      const directoryUri = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Select Directory',
        title: 'Select Directory for New Soar Project',
      });

      if (!directoryUri || directoryUri.length === 0) {
        return;
      }

      const directory = directoryUri[0].fsPath;

      // Get agent name from user
      const agentName = await vscode.window.showInputBox({
        prompt: 'Enter agent name',
        placeHolder: 'MyAgent',
        validateInput: value => {
          if (!value || value.trim().length === 0) {
            return 'Agent name cannot be empty';
          }
          if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
            return 'Agent name must start with a letter and contain only letters, numbers, hyphens, and underscores';
          }
          return null;
        },
      });

      if (!agentName) {
        return;
      }

      try {
        const projectFilePath = await projectCreator.createProject({
          directory,
          agentName,
        });

        vscode.window.showInformationMessage(`Successfully created Soar project: ${agentName}`);

        // Ask if user wants to open the project
        const openProject = await vscode.window.showInformationMessage(
          'Would you like to open the new project?',
          'Yes',
          'No'
        );

        if (openProject === 'Yes') {
          const projectFolder = path.dirname(projectFilePath);
          await vscode.commands.executeCommand(
            'vscode.openFolder',
            vscode.Uri.file(projectFolder),
            false
          );
        }
      } catch (error: any) {
        vscode.window.showErrorMessage(`Failed to create project: ${error.message}`);
      }
    })
  );

  // Initialize Datamap Tree View
  const datamapProvider = new DatamapTreeProvider();
  datamapProviderGlobal = datamapProvider;
  // Sync initial context keys with the provider's default state
  vscode.commands.executeCommand(
    'setContext',
    'soar.datamapSearchActive',
    datamapProvider.searchFilter.length > 0
  );
  const datamapTreeView = vscode.window.createTreeView('soarDatamap', {
    treeDataProvider: datamapProvider,
    showCollapseAll: true,
  });
  context.subscriptions.push(datamapTreeView);

  // Refresh the datamap tree when the inline substate-expansion setting changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('soar-dev-tools.datamap.expandHighLevelOperators')) {
        datamapProvider.refresh();
      }
    })
  );

  // Register project selection command
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.selectProject', async () => {
      const project = await projectManager.showProjectSelector();
    })
  );

  // Register undo/redo commands
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.undo', async () => {
      const undoManager = getUndoManager();

      if (!undoManager.canUndo()) {
        vscode.window.showInformationMessage('Nothing to undo');
        return;
      }

      try {
        await undoManager.undo();
        const description = undoManager.getRedoDescription();
        vscode.window.showInformationMessage(`Undone: ${description || 'Last operation'}`);
      } catch (error: any) {
        vscode.window.showErrorMessage(`Failed to undo: ${error.message}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.redo', async () => {
      const undoManager = getUndoManager();

      if (!undoManager.canRedo()) {
        vscode.window.showInformationMessage('Nothing to redo');
        return;
      }

      try {
        await undoManager.redo();
        const description = undoManager.getUndoDescription();
        vscode.window.showInformationMessage(`Redone: ${description || 'Last operation'}`);
      } catch (error: any) {
        vscode.window.showErrorMessage(`Failed to redo: ${error.message}`);
      }
    })
  );

  // Initialize context keys for undo/redo button visibility
  await vscode.commands.executeCommand('setContext', 'soar.canUndo', false);
  await vscode.commands.executeCommand('setContext', 'soar.canRedo', false);

  // Register commands for datamap tree
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.refreshDatamap', async () => {
      const activeProject = projectManager.getActiveProject();
      if (activeProject) {
        await datamapProvider.loadProjectFromFile(activeProject.projectFile);
      } else {
        // Fall back to old behavior
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (workspaceFolders && workspaceFolders.length > 0) {
          await datamapProvider.loadProject(workspaceFolders[0].uri);
        } else {
          vscode.window.showWarningMessage(
            'No workspace folder open. Use "Select Soar Project" command to choose a project.'
          );
        }
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.loadDatamap', async () => {
      const activeProject = projectManager.getActiveProject();
      if (activeProject) {
        await datamapProvider.loadProjectFromFile(activeProject.projectFile);
      } else {
        // Trigger project selection
        await vscode.commands.executeCommand('soar.selectProject');
      }
    })
  );

  // Register datamap CRUD commands
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addAttribute', async treeItem => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No datamap loaded');
        return;
      }

      const vertexId = treeItem?.vertexId || projectContext.project.datamap.rootId;
      const success = await DatamapOperationsUi.addAttribute(projectContext, vertexId);
      if (success) {
        datamapProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.editAttribute', async (treeItem: DatamapTreeItem) => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext || !treeItem?.edgeName) {
        vscode.window.showWarningMessage('No attribute selected');
        return;
      }

      if (treeItem.edgeMetadata?.isLink) {
        // Direct linked attribute — redirect the edit to the original (owner) edge.
        const ownerParentId = treeItem.edgeMetadata.ownerParentId;
        const targetId = treeItem.edgeMetadata.targetId;
        if (!ownerParentId) {
          vscode.window.showWarningMessage('Could not determine owner for this linked attribute.');
          return;
        }
        const ownerVertex = projectContext.datamapIndex.get(ownerParentId);
        const ownerEdge = (
          ownerVertex?.type === 'SOAR_ID' ? ownerVertex.outEdges : undefined
        )?.find(e => e.toId === targetId);
        if (!ownerEdge) {
          vscode.window.showWarningMessage(
            'Could not locate the original attribute on the owner vertex.'
          );
          return;
        }
        datamapProvider.setDatamapRoot(ownerParentId);
        const success = await DatamapOperationsUi.editAttribute(
          projectContext,
          targetId,
          ownerEdge.name
        );
        if (success) {
          datamapProvider.refresh();
        }
        return;
      }

      const success = await DatamapOperationsUi.editAttribute(
        projectContext,
        treeItem.vertexId,
        treeItem.edgeName
      );
      if (success) {
        datamapProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.deleteAttribute', async (treeItem: DatamapTreeItem) => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext || !treeItem?.edgeName) {
        vscode.window.showWarningMessage('No attribute selected');
        return;
      }

      if (treeItem.edgeMetadata?.isLink) {
        vscode.window.showInformationMessage(
          'Use "Remove Linked Attribute" to delete a link without affecting the shared vertex.'
        );
        return;
      }

      const success = await DatamapOperationsUi.deleteAttribute(
        projectContext,
        treeItem.vertexId,
        treeItem.edgeName
      );
      if (success) {
        datamapProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addLinkedAttribute', async treeItem => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No datamap loaded');
        return;
      }

      const vertexId = treeItem?.vertexId || projectContext.project.datamap.rootId;
      const success = await DatamapOperationsUi.addLinkedAttribute(projectContext, vertexId);
      if (success) {
        datamapProvider.refresh();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.revealLinkedOwner', async (treeItem: DatamapTreeItem) => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext || !treeItem?.edgeMetadata) {
        vscode.window.showWarningMessage('No datamap loaded');
        return;
      }

      if (!treeItem.edgeMetadata.isLink) {
        vscode.window.showInformationMessage('Selected attribute is not a linked reference.');
        return;
      }

      const ownerId = treeItem.edgeMetadata.ownerParentId;
      if (!ownerId) {
        vscode.window.showWarningMessage('Could not determine owner for this link.');
        return;
      }

      datamapProvider.setDatamapRoot(ownerId);
      vscode.window.showInformationMessage(
        `Showing owner '${ownerId}' for '^${treeItem.edgeMetadata.edgeName}'`
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'soar.deleteLinkedAttribute',
      async (treeItem: DatamapTreeItem) => {
        const projectContext = datamapProvider.getProjectContext();
        if (!projectContext || !treeItem?.edgeMetadata || !treeItem.edgeName) {
          vscode.window.showWarningMessage('No linked attribute selected');
          return;
        }

        if (!treeItem.edgeMetadata.isLink) {
          vscode.window.showInformationMessage(
            'Only linked attributes can be removed with this command.'
          );
          return;
        }

        const confirm = await vscode.window.showWarningMessage(
          `Remove link '^${treeItem.edgeMetadata.edgeName}' referencing ${treeItem.edgeMetadata.targetId}?`,
          { modal: true },
          'Remove Link'
        );

        if (confirm !== 'Remove Link') {
          return;
        }

        const undoManager = getUndoManager();
        const beforeSnapshot = await UndoManager.captureSnapshot(projectContext);

        const success = await DatamapOperationsUi.removeLinkedAttribute(
          projectContext,
          treeItem.edgeMetadata
        );

        if (success) {
          const afterSnapshot = await UndoManager.captureSnapshot(projectContext);
          const reloadDatamap = async () => {
            await datamapProvider.loadProjectFromFile(projectContext.projectFile);
          };
          undoManager.pushOperation(
            UndoManager.createSnapshotOperation(
              `Remove Linked Attribute '^${treeItem.edgeMetadata.edgeName}'`,
              projectContext,
              beforeSnapshot,
              afterSnapshot,
              reloadDatamap
            )
          );
          datamapProvider.refresh();
        }
      }
    )
  );

  // Initialize Layout Tree View
  const layoutProvider = new LayoutTreeProvider();
  layoutProviderGlobal = layoutProvider;
  // Sync initial context key for layout search
  vscode.commands.executeCommand('setContext', 'soar.layoutSearchActive', false);
  const reloadLayoutAndDatamap = async () => {
    const active = projectManager.getActiveProject();
    const projectFile = active?.projectFile ?? layoutProvider.getProjectContext()?.projectFile;
    if (!projectFile) {
      return;
    }
    await Promise.all([
      layoutProvider.loadProjectFromFile(projectFile),
      datamapProvider.loadProjectFromFile(projectFile),
    ]);
  };
  const layoutTreeView = vscode.window.createTreeView('soarLayout', {
    treeDataProvider: layoutProvider,
    showCollapseAll: true,
    dragAndDropController: new LayoutDragAndDropController(layoutProvider, reloadLayoutAndDatamap),
  });
  context.subscriptions.push(layoutTreeView);

  // Single persistent search field (webview) at the bottom of the Soar sidebar
  // that filters both the layout and datamap trees. Replaces the focus-stealing
  // input box popups.
  const searchProvider = new SoarSearchViewProvider(datamapProvider, layoutProvider);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SoarSearchViewProvider.viewType, searchProvider)
  );

  // Track the current project to avoid resetting undo on reload
  let currentProjectFile: string | null = null;

  const projectChangeDisposable = projectManager.onDidChangeActiveProject(project => {
    if (project) {
      // Only reset undo history when switching to a DIFFERENT project
      if (currentProjectFile !== project.projectFile) {
        console.log(
          `Switching from ${currentProjectFile} to ${project.projectFile} - resetting undo`
        );
        resetUndoManager();
        currentProjectFile = project.projectFile;
      } else {
        console.log(`Reloading same project ${project.projectFile} - keeping undo history`);
      }

      projectReady = Promise.all([
        datamapProvider.loadProjectFromFile(project.projectFile),
        layoutProvider.loadProjectFromFile(project.projectFile),
      ]);
    } else {
      // Project was cleared
      currentProjectFile = null;
      resetUndoManager();
    }
  });
  context.subscriptions.push(projectChangeDisposable);

  /**
   * Make sure a project is active and loaded in both trees; with none active, launch the project
   * selector. Returns false if there is still no loaded project: selection cancelled, none in the
   * workspace, or loading failed (the latter two have been reported to the user by then).
   */
  const ensureActiveProject = async (): Promise<boolean> => {
    const isLoaded = () => {
      const projectFile = projectManager.getActiveProject()?.projectFile;
      return (
        projectFile !== undefined &&
        layoutProvider.getProjectContext()?.projectFile === projectFile &&
        datamapProvider.getProjectContext()?.projectFile === projectFile
      );
    };
    await projectReady;
    if (!projectManager.getActiveProject()) {
      await projectManager.showProjectSelector();
      await projectReady;
    } else if (!isLoaded()) {
      await reloadLayoutAndDatamap();
    }
    return isLoaded();
  };

  // Register commands for layout tree
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.refreshLayout', async () => {
      const activeProject = projectManager.getActiveProject();
      if (activeProject) {
        await layoutProvider.loadProjectFromFile(activeProject.projectFile);
      } else {
        // Fall back to old behavior
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (workspaceFolders && workspaceFolders.length > 0) {
          await layoutProvider.loadProject(workspaceFolders[0].uri);
        } else {
          vscode.window.showWarningMessage(
            'No workspace folder open. Use "Select Soar Project" command to choose a project.'
          );
        }
      }
    })
  );

  // Register layout CRUD commands
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addOperator', async treeItem => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      const nodeId = treeItem?.node?.id || projectContext.project.layout.id;

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      // Prompt for operator name
      const operatorName = await vscode.window.showInputBox({
        prompt: 'Enter operator name',
        placeHolder: 'e.g., initialize, move-forward, attack',
        validateInput: value => {
          if (!value || value.trim().length === 0) {
            return 'Operator name cannot be empty';
          }
          if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
            return 'Operator name must start with a letter and contain only letters, numbers, hyphens, and underscores';
          }
          return null;
        },
      });

      if (!operatorName) {
        return;
      }

      const result = await LayoutOperations.addOperatorInternal(
        projectContext,
        nodeId,
        operatorName,
        {
          showMessages: true,
          openFile: true,
          reloadCallback: reloadViews,
        }
      );

      if (result.success) {
        await reloadViews();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addImpasseOperator', async treeItem => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      const nodeId = treeItem?.node?.id || projectContext.project.layout.id;

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      // Show picker for impasse operator type
      const impasseTypes: { label: string; value: any }[] = [
        { label: 'Operator Tie', value: 'Impasse__Operator_Tie' },
        { label: 'Operator Conflict', value: 'Impasse__Operator_Conflict' },
        { label: 'Operator Constraint-Failure', value: 'Impasse__Operator_Constraint-Failure' },
        { label: 'State No-Change', value: 'Impasse__State_No-Change' },
      ];

      const selected = await vscode.window.showQuickPick(impasseTypes, {
        placeHolder: 'Select impasse type',
      });

      if (!selected) {
        return;
      }

      const result = await LayoutOperations.addImpasseOperatorInternal(
        projectContext,
        nodeId,
        selected.value,
        {
          showMessages: true,
          openFile: true,
          reloadCallback: reloadViews,
        }
      );

      if (result.success) {
        await reloadViews();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addFile', async (treeItem?: LayoutTreeItem) => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      const nodeId = treeItem?.node?.id || projectContext.project.layout.id;
      const folderPath = treeItem?.getFolderPath();

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      // Prompt for file name
      const fileName = await vscode.window.showInputBox({
        prompt: 'Enter file name (without .soar extension)',
        placeHolder: 'e.g., utilities, helpers, common',
        validateInput: value => {
          if (!value || value.trim().length === 0) {
            return 'File name cannot be empty';
          }
          if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
            return 'File name must start with a letter and contain only letters, numbers, hyphens, and underscores';
          }
          return null;
        },
      });

      if (!fileName) {
        return;
      }

      const result = await LayoutOperations.addFileInternal(projectContext, nodeId, fileName, {
        showMessages: true,
        openFile: true,
        reloadCallback: reloadViews,
      });

      if (result.success) {
        await reloadViews();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addFolder', async treeItem => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      const nodeId = treeItem?.node?.id || projectContext.project.layout.id;

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      // Prompt for folder name
      const folderName = await vscode.window.showInputBox({
        prompt: 'Enter folder name',
        placeHolder: 'e.g., operators, substates, utilities',
        validateInput: value => {
          if (!value || value.trim().length === 0) {
            return 'Folder name cannot be empty';
          }
          if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value)) {
            return 'Folder name must start with a letter and contain only letters, numbers, hyphens, and underscores';
          }
          return null;
        },
      });

      if (!folderName) {
        return;
      }

      const result = await LayoutOperations.addFolderInternal(projectContext, nodeId, folderName, {
        showMessages: true,
        reloadCallback: reloadViews,
      });

      if (result.success) {
        await reloadViews();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.renameNode', async treeItem => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext || !treeItem?.node) {
        vscode.window.showWarningMessage('No node selected');
        return;
      }

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      const success = await LayoutOperations.renameNode(
        projectContext,
        treeItem.node.id,
        reloadViews
      );
      if (success) {
        await reloadViews();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.deleteNode', async treeItem => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext || !treeItem?.node) {
        vscode.window.showWarningMessage('No node selected');
        return;
      }

      const parentNode = layoutProvider.getParentNode(treeItem.node.id);
      if (!parentNode) {
        vscode.window.showErrorMessage('Cannot delete root node');
        return;
      }

      // Use undoable version
      const reloadViews = async () => {
        await layoutProvider.loadProjectFromFile(projectContext.projectFile);
        await datamapProvider.loadProjectFromFile(projectContext.projectFile);
      };

      const success = await LayoutOperations.deleteNode(
        projectContext,
        treeItem.node.id,
        parentNode.id,
        false,
        reloadViews
      );
      if (success) {
        await reloadViews();
      }
    })
  );

  // Visual data map (React Flow webview). Resolves with the number of vertices drawn (used by
  // the integration tests).
  const showDatamapGraph = (focus?: GraphFocus): Promise<number> =>
    DatamapGraphPanel.show(
      context.extensionUri,
      {
        getContext: () => datamapProvider.getProjectContext(),
        onEdited: () => datamapProvider.refresh(),
      },
      focus
    ).rendered;

  // Register view datamap command for layout nodes: opens the visual data map framed on the
  // node's datamap and switches the datamap tree to it
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.viewDatamap', async (treeItem?: LayoutTreeItem) => {
      // Only the context menu passes a tree item. From the Command Palette, use the node
      // selected in the project structure if it has a datamap, otherwise the root datamap.
      let node = treeItem?.node;
      const selectedId = layoutTreeView.selection[0]?.node.id;
      if (!node && !(await ensureActiveProject())) {
        return;
      }
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        return;
      }
      if (!node) {
        const selected = selectedId ? projectContext.layoutIndex.get(selectedId) : undefined;
        node =
          selected && 'dmId' in selected && selected.dmId
            ? selected
            : projectContext.project.layout;
      }

      // Get datamap ID - use null for root node (OPERATOR_ROOT)
      const datamapId =
        node.type !== 'OPERATOR_ROOT' && 'dmId' in node ? (node.dmId ?? null) : null;

      // Check if node has a datamap (all nodes should, including root)
      if (datamapId === null && node.type !== 'OPERATOR_ROOT') {
        vscode.window.showInformationMessage('This node does not have an associated datamap');
        return;
      }

      // Switch datamap view to this node's datamap
      datamapProvider.setDatamapRoot(datamapId);

      // Update layout view to highlight this node
      layoutProvider.setCurrentDatamap(datamapId);

      // Show success message
      const displayName = datamapId === null ? `${node.name} (root)` : node.name;
      vscode.window.showInformationMessage(`Viewing datamap for: ${displayName}`);

      return showDatamapGraph({ vertexId: datamapId ?? undefined });
    })
  );

  // Register view root datamap command
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.viewRootDatamap', async () => {
      const projectContext = datamapProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      // Switch back to root datamap
      datamapProvider.setDatamapRoot(null);

      // Update layout view to highlight the root
      layoutProvider.setCurrentDatamap(null);

      vscode.window.showInformationMessage('Viewing root datamap');
    })
  );

  // Auto-discover and load projects
  projectReady = (async () => {
    await projectManager.discoverProjects();
    await projectManager.restoreActiveProject();

    const activeProject = projectManager.getActiveProject();
    if (!activeProject) {
      // Try to auto-load from first workspace folder for backward compatibility
      if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
        await layoutProvider.loadProject(vscode.workspace.workspaceFolders[0].uri);
        await datamapProvider.loadProject(vscode.workspace.workspaceFolders[0].uri);
      }
    }
  })();

  // Register project sync commands
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.findOrphanedFiles', async () => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      vscode.window.showInformationMessage('Scanning for orphaned .soar files...');

      const orphanedFiles = await ProjectSync.findOrphanedFiles(projectContext);
      const report = ProjectSync.generateOrphanedFilesReport(orphanedFiles);

      // Show report in output channel
      const outputChannel = vscode.window.createOutputChannel('Soar Project Sync');
      outputChannel.clear();
      outputChannel.appendLine(report);
      outputChannel.show();

      if (orphanedFiles.length > 0) {
        const action = await vscode.window.showInformationMessage(
          `Found ${orphanedFiles.length} orphaned .soar file(s). Would you like to add them to the project?`,
          'Add Files',
          'Cancel'
        );

        if (action === 'Add Files') {
          vscode.commands.executeCommand('soar.syncProjectFiles');
        }
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.findMissingFiles', async () => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      vscode.window.showInformationMessage('Checking for missing files referenced in project...');

      const missingFiles = await ProjectSync.findMissingFiles(projectContext);

      // Show report in output channel
      const outputChannel = vscode.window.createOutputChannel('Soar Project Validation');
      outputChannel.clear();
      outputChannel.appendLine('=== Missing Files Report ===\n');
      outputChannel.appendLine(`Project: ${path.basename(projectContext.projectFile)}\n`);

      if (missingFiles.length === 0) {
        outputChannel.appendLine('✓ All files referenced in the project exist on disk.');
      } else {
        outputChannel.appendLine(`✗ Found ${missingFiles.length} missing file(s):\n`);
        for (const file of missingFiles) {
          outputChannel.appendLine(`  • ${file.relativePath}`);
          outputChannel.appendLine(`    Referenced in: ${file.referencedIn}\n`);
        }
      }

      outputChannel.show();

      // Show interactive dialog
      await ProjectSync.showMissingFilesDialog(projectContext, missingFiles);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.syncProjectFiles', async () => {
      const projectContext = layoutProvider.getProjectContext();
      if (!projectContext) {
        vscode.window.showWarningMessage('No project loaded');
        return;
      }

      const orphanedFiles = await ProjectSync.findOrphanedFiles(projectContext);

      if (orphanedFiles.length === 0) {
        vscode.window.showInformationMessage(
          'No orphaned .soar files found. All files are in the project!'
        );
        return;
      }

      // Show selection dialog
      const selectedFiles = await ProjectSync.showOrphanedFilesDialog(
        projectContext,
        orphanedFiles
      );

      if (selectedFiles.length === 0) {
        return;
      }

      // Add files to project
      const addedCount = await ProjectSync.addOrphanedFilesToProject(
        projectContext,
        selectedFiles,
        async () => {
          await layoutProvider.refresh();
        }
      );

      if (addedCount > 0) {
        layoutProvider.refresh();
        vscode.window.showInformationMessage(`Added ${addedCount} file(s) to the project`);
      }
    })
  );

  // Register validate command
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.validateAgainstDatamap', async () => {
      await validateCurrentDocument();
    })
  );

  // Register the combined project-wide check command (datamap + LSP validation,
  // datamap integrity, and operator/datamap sync in one pass)
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.checkProject', async () => {
      await checkProject(layoutProvider);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('soar.showWorkingMemoryGraph', () => {
      WorkingMemoryPanel.showMain(context.extensionUri);
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.addWorkingMemoryView', async (line?: string) => {
      const input =
        typeof line === 'string'
          ? line
          : await vscode.window.showInputBox({
              title: 'Add Working Memory View',
              prompt:
                'A print command; the result is shown as a live graph, refreshed on every stop.',
              value: 'print <s> -d 3',
              validateInput: value =>
                /^\s*print(\s|$)/i.test(value) && !/[;\r\n]/.test(value)
                  ? undefined
                  : 'Enter a single print command, e.g. print <o> -d 3',
            });
      if (input) {
        WorkingMemoryPanel.showPrint(context.extensionUri, input);
      }
    })
  );
  context.subscriptions.push(
    vscode.debug.onDidStartDebugSession(session => {
      if (session.type !== 'soar-sml') {
        return;
      }
      const views = session.configuration?.workingMemoryViews;
      if (Array.isArray(views)) {
        for (const line of views) {
          if (typeof line === 'string' && line.trim()) {
            WorkingMemoryPanel.showPrint(context.extensionUri, line);
          }
        }
      }
    })
  );

  // The visual data map follows datamap tree reloads/edits
  context.subscriptions.push(
    vscode.commands.registerCommand('soar.showDatamapGraph', async () =>
      (await ensureActiveProject()) ? showDatamapGraph() : undefined
    ),
    datamapProvider.onDidChangeTreeData(() => DatamapGraphPanel.refreshIfOpen())
  );

  // Auto-validate on file save
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(async document => {
      if (document.languageId === 'soar') {
        DatamapGraphPanel.refreshUsageIfOpen();
        // A saved production may change operator augmentations; rebuild the
        // project-wide index so the propose/apply check stays accurate.
        const ctx = datamapProviderGlobal?.getProjectContext();
        if (ctx) {
          ctx.operatorAugmentationIndex = undefined;
        }
        await validateDocument(document);
      }
    })
  );

  // Watch .soarignore for changes and invalidate the cache
  const soarIgnoreWatcher = vscode.workspace.createFileSystemWatcher(`**/${SOAR_IGNORE_FILENAME}`);
  const invalidateSoarIgnoreCache = () => {
    soarIgnoreCache = null;
  };
  soarIgnoreWatcher.onDidChange(invalidateSoarIgnoreCache);
  soarIgnoreWatcher.onDidCreate(invalidateSoarIgnoreCache);
  soarIgnoreWatcher.onDidDelete(invalidateSoarIgnoreCache);
  context.subscriptions.push(soarIgnoreWatcher);

  // Auto-validate on file open
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(async document => {
      if (document.languageId === 'soar') {
        await validateDocument(document);
      }
    })
  );

  // Validate all open Soar documents
  vscode.workspace.textDocuments.forEach(doc => {
    if (doc.languageId === 'soar') {
      validateDocument(doc);
    }
  });

  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider('soar', {
      provideDefinition(document, position) {
        if (!isSourceScript(document.fileName)) {
          return null;
        }

        const result = sourceScriptAnalyzer.resolveDefinition(
          document.getText(),
          document.fileName,
          { line: position.line, character: position.character }
        );

        if (!result) {
          return null;
        }

        const targetUri = vscode.Uri.file(result.targetPath);
        return new vscode.Location(targetUri, new vscode.Position(0, 0));
      },
    })
  );

  // Return API for testing
  return {
    getProjectManager: () => projectManager,
  };
}

/**
 * Build (and cache on the project context) the project-wide operator
 * augmentation index used by the propose/apply consistency check. No-op if it
 * is already present; cleared on save so it rebuilds with fresh augmentations.
 */
async function ensureOperatorAugmentationIndex(
  projectContext: import('./server/visualSoarProject.js').ProjectContext
): Promise<void> {
  if (projectContext.operatorAugmentationIndex) {
    return;
  }
  try {
    const soarFiles = await ProjectSync.collectExistingSoarFiles(projectContext);
    const docs = await Promise.all(
      soarFiles.map(async filePath =>
        parser.parse(filePath, await fs.promises.readFile(filePath, 'utf8'), 0)
      )
    );
    projectContext.operatorAugmentationIndex =
      DatamapValidator.buildOperatorAugmentationIndex(docs);
  } catch {
    // On any IO/parse failure, use an empty index so the check is simply skipped.
    projectContext.operatorAugmentationIndex = new Map();
  }
}

/**
 * Cross-reference the project datamap against every production and report:
 *  - `stale`: datamap attributes never tested and never created
 *  - `testedNotCreated`: datamap attributes tested by a condition but created
 *    by no action anywhere (those conditions can never match)
 * Gated by the `soar-dev-tools.datamap.checkStaleItems` setting (default on).
 * Returns empty arrays when disabled or on any parse/IO failure.
 */
async function runStaleDatamapCheck(
  projectContext: import('./server/visualSoarProject.js').ProjectContext
): Promise<{
  stale: import('./datamap/datamapUsage.js').StaleDatamapItem[];
  testedNotCreated: import('./datamap/datamapUsage.js').StaleDatamapItem[];
}> {
  const empty = { stale: [], testedNotCreated: [] };
  const enabled = vscode.workspace
    .getConfiguration('soar-dev-tools')
    .get<boolean>('datamap.checkStaleItems', true);
  if (!enabled) {
    return empty;
  }

  try {
    const soarFiles = await ProjectSync.collectExistingSoarFiles(projectContext);
    const docs = await Promise.all(
      soarFiles.map(async filePath =>
        parser.parse(filePath, await fs.promises.readFile(filePath, 'utf8'), 0)
      )
    );
    const usage = DatamapUsageAnalyzer.analyzeDatamapUsage(
      projectContext.project,
      projectContext.datamapIndex,
      docs
    );
    return { stale: usage.neverTestedOrCreated, testedNotCreated: usage.testedNotCreated };
  } catch {
    return empty;
  }
}

/**
 * Validate a single document against the datamap
 */
async function validateDocument(document: vscode.TextDocument): Promise<void> {
  const projectContext = datamapProviderGlobal.getProjectContext();

  if (!projectContext) {
    // No project loaded, clear diagnostics
    diagnosticsCollection.delete(document.uri);
    return;
  }

  try {
    // Check .soarignore — skip validation for ignored files
    const projectRoot = path.dirname(projectContext.projectFile);
    if (soarIgnoreCache?.projectRoot !== projectRoot) {
      soarIgnoreCache = { projectRoot, ig: await loadSoarIgnore(projectRoot) };
    }
    const relativeFilePath = path.relative(projectRoot, document.fileName);
    if (isIgnoredByPatterns(soarIgnoreCache.ig, relativeFilePath)) {
      diagnosticsCollection.delete(document.uri);
      return;
    }

    // Parse the document
    const documentText = document.getText();

    if (isSourceScript(document.fileName)) {
      const sourceDiagnostics = sourceScriptAnalyzer.analyze(documentText, document.fileName);
      const diagnostics = sourceDiagnostics.map(diag => {
        const range = new vscode.Range(
          diag.range.start.line,
          diag.range.start.character,
          diag.range.end.line,
          diag.range.end.character
        );
        const vscodeDiag = new vscode.Diagnostic(
          range,
          diag.message,
          diag.severity === 'error'
            ? vscode.DiagnosticSeverity.Error
            : vscode.DiagnosticSeverity.Warning
        );
        vscodeDiag.source = 'soar-source-script';
        return vscodeDiag;
      });

      diagnosticsCollection.set(document.uri, diagnostics);
      return;
    }

    // Ensure the project-wide operator augmentation index is available so the
    // cross-file propose/apply consistency check can run.
    await ensureOperatorAugmentationIndex(projectContext);

    const soarDoc = parser.parse(document.uri.toString(), documentText, document.version);

    // Validate against datamap
    const errors = validator.validateDocument(soarDoc, projectContext, documentText, {
      sourceFilePath: document.fileName,
    });

    // Create diagnostics
    const diagnostics = createDiagnostics(errors);

    // Update diagnostics collection
    diagnosticsCollection.set(document.uri, diagnostics);

    // Show status message
    if (errors.length > 0) {
      vscode.window.setStatusBarMessage(
        `$(warning) ${errors.length} datamap validation issue(s) found`,
        3000
      );
    }
  } catch (error: any) {
    console.error('Validation error:', error);
  }
}

function isSourceScript(filePath: string): boolean {
  return filePath.toLowerCase().endsWith('_source.soar');
}

/**
 * Validate the currently active document
 */
async function validateCurrentDocument(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'soar') {
    vscode.window.showWarningMessage('No active Soar file');
    return;
  }

  const projectContext = datamapProviderGlobal.getProjectContext();
  if (!projectContext) {
    vscode.window.showWarningMessage('No datamap loaded. Load a project file first.');
    return;
  }

  await validateDocument(editor.document);

  const diagnostics = diagnosticsCollection.get(editor.document.uri);
  const errorCount = diagnostics?.length || 0;

  if (errorCount === 0) {
    vscode.window.showInformationMessage('✓ No datamap validation issues found');
  } else {
    vscode.window.showWarningMessage(
      `Found ${errorCount} datamap validation issue(s). Check the Problems panel.`
    );
  }
}

/**
 * Validate all Soar files in the selected/active project
 */
/**
 * Run datamap validation across every Soar file in the project.
 * Returns null when there is nothing to validate (no project / no files);
 * otherwise the file count and total number of datamap issues found.
 */
async function runDatamapValidation(
  projectContext: ProjectContext
): Promise<{ fileCount: number; totalErrors: number } | null> {
  const soarFiles = await ProjectSync.collectExistingSoarFiles(projectContext);
  const soarFileUris = soarFiles.map(filePath => vscode.Uri.file(filePath));

  if (soarFileUris.length === 0) {
    return null;
  }

  let totalErrors = 0;

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Validating project files against datamap',
      cancellable: false,
    },
    async progress => {
      for (let i = 0; i < soarFileUris.length; i++) {
        const fileUri = soarFileUris[i];
        progress.report({
          increment: 100 / soarFileUris.length,
          message: `${i + 1}/${soarFileUris.length}: ${path.basename(fileUri.fsPath)}`,
        });

        const document = await vscode.workspace.openTextDocument(fileUri);
        await validateDocument(document);

        const diagnostics = diagnosticsCollection.get(document.uri);
        totalErrors += diagnostics?.length || 0;
      }
    }
  );

  return { fileCount: soarFileUris.length, totalErrors };
}

function getLspDiagnostics(documentUri: vscode.Uri): readonly vscode.Diagnostic[] {
  const diagnostics = vscode.languages.getDiagnostics(documentUri);
  return diagnostics.filter(diagnostic => {
    const source = (diagnostic.source || '').toLowerCase();
    return source === 'soar-validator' || source === 'soar-project-validator';
  });
}

async function waitForDiagnosticsUpdate(documentUri: vscode.Uri, timeoutMs: number): Promise<void> {
  await new Promise<void>(resolve => {
    let settled = false;

    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      changeDisposable.dispose();
      clearTimeout(timer);
      resolve();
    };

    const changeDisposable = vscode.languages.onDidChangeDiagnostics(event => {
      if (event.uris.some(uri => uri.toString() === documentUri.toString())) {
        finish();
      }
    });

    const timer = setTimeout(() => {
      finish();
    }, timeoutMs);
  });
}

/**
 * Check all Soar files in the selected/active project against LSP diagnostics
 */
/**
 * Run LSP diagnostics across every Soar file in the project.
 * Returns null when there is nothing to check; otherwise file/issue counts.
 */
async function runLspValidation(
  projectContext: ProjectContext
): Promise<{ fileCount: number; totalIssues: number; filesWithIssues: number } | null> {
  const soarFiles = await ProjectSync.collectExistingSoarFiles(projectContext);
  const soarFileUris = soarFiles.map(filePath => vscode.Uri.file(filePath));

  if (soarFileUris.length === 0) {
    return null;
  }

  let totalIssues = 0;
  let filesWithIssues = 0;

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'Checking project files against LSP',
      cancellable: false,
    },
    async progress => {
      for (let i = 0; i < soarFileUris.length; i++) {
        const fileUri = soarFileUris[i];
        progress.report({
          increment: 100 / soarFileUris.length,
          message: `${i + 1}/${soarFileUris.length}: ${path.basename(fileUri.fsPath)}`,
        });

        await vscode.workspace.openTextDocument(fileUri);
        await waitForDiagnosticsUpdate(fileUri, 300);

        const lspDiagnostics = getLspDiagnostics(fileUri);
        const issueCount = lspDiagnostics.length;
        totalIssues += issueCount;
        if (issueCount > 0) {
          filesWithIssues += 1;
        }
      }
    }
  );

  return { fileCount: soarFileUris.length, totalIssues, filesWithIssues };
}

/**
 * Run every project-wide check in one pass:
 *  - datamap validation across all Soar files (Problems panel)
 *  - LSP diagnostics across all Soar files (Problems panel)
 *  - datamap structural integrity (dangling / unreachable-root edges)
 *  - operator ↔ datamap name sync
 * Presents a single combined summary with an optional detailed report.
 */
async function checkProject(layoutProvider: LayoutTreeProvider): Promise<void> {
  const projectContext = datamapProviderGlobal.getProjectContext();
  if (!projectContext) {
    vscode.window.showWarningMessage('No project loaded. Load a project file first.');
    return;
  }

  const projectName = path.basename(projectContext.projectFile, '.vsa.json');

  const datamapResult = await runDatamapValidation(projectContext);
  const lspResult = await runLspValidation(projectContext);
  const integrityIssues = DatamapMetadataCache.checkLinkedAttributeIntegrity(
    projectContext.project,
    projectContext.datamapIndex
  );
  const syncIssues = LayoutOperations.checkOperatorDatamapSync(projectContext);
  const { stale: staleItems, testedNotCreated: testedNotCreatedItems } =
    await runStaleDatamapCheck(projectContext);

  if (!datamapResult && !lspResult) {
    vscode.window.showInformationMessage('No Soar files found in project');
    return;
  }

  const datamapErrors = datamapResult?.totalErrors ?? 0;
  const lspIssues = lspResult?.totalIssues ?? 0;
  const fileCount = datamapResult?.fileCount ?? lspResult?.fileCount ?? 0;
  const totalProblems =
    datamapErrors +
    lspIssues +
    integrityIssues.length +
    syncIssues.length +
    staleItems.length +
    testedNotCreatedItems.length;

  if (totalProblems === 0) {
    vscode.window.showInformationMessage(
      `✓ Project "${projectName}" passed all checks (${fileCount} file(s), datamap + LSP + integrity + operator sync + stale items).`
    );
    return;
  }

  const parts: string[] = [];
  if (datamapErrors > 0) {
    parts.push(`${datamapErrors} datamap issue(s)`);
  }
  if (lspIssues > 0) {
    parts.push(`${lspIssues} LSP issue(s)`);
  }
  if (integrityIssues.length > 0) {
    parts.push(`${integrityIssues.length} integrity issue(s)`);
  }
  if (syncIssues.length > 0) {
    parts.push(`${syncIssues.length} operator-sync issue(s)`);
  }
  if (staleItems.length > 0) {
    parts.push(`${staleItems.length} stale datamap item(s)`);
  }
  if (testedNotCreatedItems.length > 0) {
    parts.push(`${testedNotCreatedItems.length} tested-but-never-created datamap item(s)`);
  }

  const action = await vscode.window.showWarningMessage(
    `Project "${projectName}": ${parts.join(', ')}. Datamap/LSP issues are in the Problems panel.`,
    'Show Details'
  );

  if (action === 'Show Details') {
    const lines: string[] = [
      `Project check report for "${projectName}"`,
      `${'─'.repeat(60)}`,
      `Files checked: ${fileCount}`,
      `Datamap validation issues: ${datamapErrors} (see Problems panel)`,
      `LSP issues: ${lspIssues} across ${
        lspResult?.filesWithIssues ?? 0
      } file(s) (see Problems panel)`,
      '',
      `Datamap integrity issues: ${integrityIssues.length}`,
      ...integrityIssues.map(
        i =>
          `  • [${i.kind}] ^${i.attributeName} (parent: ${i.parentVertexId} → ${i.targetVertexId})`
      ),
      '',
      `Operator/datamap sync issues: ${syncIssues.length}`,
      ...syncIssues.map(i => `  • [${i.nodeType}] ${i.message}`),
      '',
      `Stale / unused datamap items (never tested or created): ${staleItems.length}`,
      ...staleItems.map(i => `  • ^${i.attributeName} (${i.path}) — ${i.message}`),
      '',
      `Tested-but-never-created datamap items (conditions can never match): ${testedNotCreatedItems.length}`,
      ...testedNotCreatedItems.map(i => `  • ^${i.attributeName} (${i.path}) — ${i.message}`),
    ];
    const doc = await vscode.workspace.openTextDocument({
      language: 'plaintext',
      content: lines.join('\n'),
    });
    await vscode.window.showTextDocument(doc);
  }
}

/**
 * Extension deactivation function
 * Called when the extension is deactivated
 */
export function deactivate() {
  console.log('Soar extension is now deactivated');
  // Cleanup LSP client (Phase 3)
  return lspClient.deactivate();
}
