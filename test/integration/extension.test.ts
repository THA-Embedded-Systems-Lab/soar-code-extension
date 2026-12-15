import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ProjectLoader } from '../../src/server/projectLoader.js';
import { ProjectContext } from '../../src/server/visualSoarProject.js';
import { buildDatamapGraph } from '../../src/datamap/datamapGraph.js';

/**
 * Integration Test Suite
 *
 * These tests verify VS Code-specific functionality that requires the full extension host environment.
 * Unit tests (LSP, datamap validation, project operations) are in test/helpers/
 */

suite('Extension Integration Tests', () => {
  let workspaceUri: vscode.Uri;
  let extension: vscode.Extension<any> | undefined;
  let workspaceSoarFileUri: vscode.Uri;

  function findTopLevelSoarFile(workspacePath: string): string {
    const entries = fs.readdirSync(workspacePath, { withFileTypes: true });
    const soarFile = entries.find(entry => entry.isFile() && entry.name.endsWith('.soar'));

    if (!soarFile) {
      throw new Error(`No top-level .soar file found in test workspace: ${workspacePath}`);
    }

    return path.join(workspacePath, soarFile.name);
  }

  suiteSetup(async () => {
    // The opened workspace: a throwaway copy of a test project (see runTest.ts)
    workspaceUri = vscode.workspace.workspaceFolders![0].uri;
    workspaceSoarFileUri = vscode.Uri.file(findTopLevelSoarFile(workspaceUri.fsPath));

    // Ensure extension is activated
    extension = vscode.extensions.getExtension('tha-embedded-systems-lab.soar-dev-tools');
    if (!extension?.isActive) {
      await extension?.activate();
    }

    // Give extension time to initialize
    await new Promise(resolve => setTimeout(resolve, 1000));
  });

  test('Extension should be present and active', () => {
    assert.ok(extension, 'Extension should be found');
    assert.ok(extension?.isActive, 'Extension should be active');
  });

  test('Should execute soar.refreshLayout command', async () => {
    await vscode.commands.executeCommand('soar.refreshLayout');
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.ok(true, 'Command should execute without error');
  });

  test('Should execute soar.refreshDatamap command', async () => {
    await vscode.commands.executeCommand('soar.refreshDatamap');
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.ok(true, 'Command should execute without error');
  });

  test('Should execute soar.loadDatamap command', async () => {
    await vscode.commands.executeCommand('soar.loadDatamap');
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.ok(true, 'Command should execute without error');
  });

  test('Should recognize .soar files with correct language ID', async () => {
    const document = await vscode.workspace.openTextDocument(workspaceSoarFileUri);
    assert.strictEqual(document.languageId, 'soar', 'File should be recognized as Soar language');
  });

  test('Should provide LSP diagnostics for opened Soar files', async () => {
    await vscode.workspace.openTextDocument(workspaceSoarFileUri);

    // Wait for LSP to process the file
    await new Promise(resolve => setTimeout(resolve, 1500));

    const diagnostics = vscode.languages.getDiagnostics(workspaceSoarFileUri);
    assert.ok(Array.isArray(diagnostics), 'Should be able to get diagnostics from LSP');
  });

  test('Should execute project validation command', async function () {
    this.timeout(20000);

    await vscode.commands.executeCommand('soar.loadDatamap');
    await new Promise(resolve => setTimeout(resolve, 500));

    // checkProject can surface a "Show Details" warning notification when the
    // project has findings; awaiting that Thenable blocks until the notification
    // is dismissed, which never happens in the headless host. We only assert the
    // command is wired and runs without throwing, so start it and let it settle.
    void vscode.commands.executeCommand('soar.checkProject');
    await new Promise(resolve => setTimeout(resolve, 3000));

    assert.ok(true, 'Validation command should execute without error');
  });

  suite('Viewing the datamap', () => {
    let project: ProjectContext;

    /** Run `action` and return the notifications the extension showed meanwhile. */
    async function captureNotifications(
      action: () => Thenable<unknown>
    ): Promise<{ info: string[]; warnings: string[] }> {
      const shown = { info: [] as string[], warnings: [] as string[] };
      const window = vscode.window as any;
      const { showInformationMessage, showWarningMessage } = window;
      window.showInformationMessage = async (message: string) => void shown.info.push(message);
      window.showWarningMessage = async (message: string) => void shown.warnings.push(message);
      try {
        await action();
      } finally {
        Object.assign(window, { showInformationMessage, showWarningMessage });
      }
      return shown;
    }

    suiteSetup(async () => {
      const projectFile = path.join(workspaceUri.fsPath, 'BW-Hierarchical.vsa.json');
      project = await new ProjectLoader().loadProject(projectFile);
      await vscode.commands.executeCommand('soar.loadDatamap'); // activates the project if needed
      await vscode.commands.executeCommand('soar.refreshLayout');
      await vscode.commands.executeCommand('soar.refreshDatamap');
    });

    const closeEditors = () => vscode.commands.executeCommand('workbench.action.closeAllEditors');
    setup(closeEditors);
    suiteTeardown(closeEditors);

    function graphTabs(): vscode.Tab[] {
      return vscode.window.tabGroups.all
        .flatMap(group => group.tabs)
        .filter(
          tab =>
            tab.input instanceof vscode.TabInputWebview &&
            tab.input.viewType.endsWith('soarDatamapGraph')
        );
    }

    /**
     * Run a command that opens the graph. It resolves only after the webview loaded its bundle,
     * received the graph and rendered it, so a blank or crashed webview fails by timeout.
     */
    async function assertOpensGraph(command: string, ...args: unknown[]): Promise<void> {
      const drawn = await vscode.commands.executeCommand<number>(command, ...args);
      const expected = buildDatamapGraph(project).nodes.length;
      assert.ok(expected > 1, 'Test project should have more than the root vertex');
      assert.strictEqual(drawn, expected, 'Every datamap vertex should be drawn');
      assert.strictEqual(graphTabs().length, 1, 'One datamap graph tab should be open');
    }

    test('soar.showDatamapGraph opens the graph and draws every vertex', () =>
      assertOpensGraph('soar.showDatamapGraph'));

    test('soar.viewDatamap without a tree item (Command Palette) opens the graph', async () => {
      const shown = await captureNotifications(() => assertOpensGraph('soar.viewDatamap'));
      assert.deepStrictEqual(shown, {
        info: [`Viewing datamap for: ${project.project.layout.name} (root)`],
        warnings: [],
      });
    });

    test('soar.viewDatamap on a high-level operator opens the graph and reuses its tab', async () => {
      const node = [...project.layoutIndex.values()].find(n => n.type === 'HIGH_LEVEL_OPERATOR');
      assert.ok(node, 'Test project should contain a high-level operator');
      const shown = await captureNotifications(() =>
        assertOpensGraph('soar.viewDatamap', { node })
      );
      assert.deepStrictEqual(shown, {
        info: [`Viewing datamap for: ${node.name}`],
        warnings: [],
      });

      const column = graphTabs()[0].group.viewColumn;
      await captureNotifications(() => assertOpensGraph('soar.viewDatamap', { node }));
      assert.strictEqual(graphTabs()[0].group.viewColumn, column, 'Graph should stay in place');
    });

    // Last: it leaves no project active.
    test('viewing the datamap with no active project launches the project selector', async () => {
      const projectFile = path.join(workspaceUri.fsPath, 'BW-Hierarchical.vsa.json');
      const activeState = path.join(workspaceUri.fsPath, '.vscode', 'soar-active-project.json');
      assert.ok(fs.existsSync(activeState), 'A project should be active before');
      const projectContent = fs.readFileSync(projectFile);
      for (const name of ['first', 'second']) {
        fs.copyFileSync(projectFile, path.join(workspaceUri.fsPath, `${name}.vsa.json`));
      }

      // Deleting the active project's file deactivates it.
      fs.rmSync(projectFile);
      while (fs.existsSync(activeState)) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }

      const window = vscode.window as any;
      const { showQuickPick } = window;
      let offered: string[] = [];
      let choice: string | undefined;
      window.showQuickPick = async (items: { label: string }[]) => {
        offered = items.map(item => item.label).sort();
        return items.find(item => item.label === choice);
      };
      try {
        for (const command of ['soar.viewDatamap', 'soar.showDatamapGraph']) {
          offered = [];
          await vscode.commands.executeCommand(command); // cancelled
          assert.deepStrictEqual(offered, ['first (BW-Hierarchical)', 'second (BW-Hierarchical)']);
          assert.strictEqual(graphTabs().length, 0, `${command}: cancelling opens nothing`);
        }

        choice = 'second (BW-Hierarchical)';
        await assertOpensGraph('soar.viewDatamap');
        const active = JSON.parse(fs.readFileSync(activeState, 'utf8')).projectFile;
        assert.strictEqual(path.basename(active), 'second.vsa.json');

        offered = [];
        await assertOpensGraph('soar.viewDatamap');
        assert.deepStrictEqual(offered, [], 'No selector once a project is active');
      } finally {
        window.showQuickPick = showQuickPick;
        // Back to the original project, with none active once `second` is gone.
        fs.writeFileSync(projectFile, projectContent);
        const wasActive = fs.existsSync(activeState);
        for (const name of ['first', 'second']) {
          fs.rmSync(path.join(workspaceUri.fsPath, `${name}.vsa.json`), { force: true });
        }
        while (wasActive && fs.existsSync(activeState)) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }
    });
  });
});
