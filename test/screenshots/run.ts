/**
 * Regenerates the README screenshots (doc/Images/generated/<scene>-<dark|light>.png).
 *
 *   xvfb-run -a npm run docs:screenshots     (inside the devcontainer, see .devcontainer/)
 *
 * Playwright drives the real VS Code build (pinned below) with this extension loaded. Not part of
 * `npm test` / `test:ci`: pixels depend on fonts and libraries, so only the devcontainer image
 * reproduces them, and the result is committed by hand.
 */

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';
import { _electron as electron, ElectronApplication, Frame, Page } from 'playwright-core';

// One place to bump when updating the VS Code the screenshots are taken with.
const VSCODE_VERSION = '1.151.0';
let workspaceDir = '';
// Rendered at 2x (2880x1800 px): the layout stays that of a 1440x900 window, text and icons are sharp.
const SCALE = 2;
const MIN_PIXELS = { width: 2560, height: 1440 }; // "2.7K"
const WINDOW = { width: 1440, height: 900 };
// Decision-cycle phases to step after the initial stop, so an operator is selected.
const STEPS = 8;
const THEMES = { dark: 'Default Dark Modern', light: 'Default Light Modern' } as const;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixture = path.join(repoRoot, 'test/legacy-agents/Agents/BW-Hierarchical');
const scratch = path.join(repoRoot, '.vscode-test/screenshots');
const outDir = path.join(repoRoot, 'doc/Images/generated');

/** Typo'd attributes so the Problems panel has something to show. */
const BROKEN_RULE = `
sp {open-gripper*typo
   (state <s> ^operator <o> ^blokcs <b>)
-->
   (<s> ^griper <g>)
}
`;
const BROKEN_FILE = 'BW-Hierarchical/move-block/pick-up/open-gripper.soar';

interface Scene {
  name: string;
  run: (page: Page, shot: () => Promise<void>) => Promise<void>;
}

/** Opens the Command Palette (F1 pre-fills `>`) and types `query`. */
async function palette(page: Page, query: string): Promise<void> {
  await page.keyboard.press('F1');
  await page.keyboard.type(query);
  await page.waitForTimeout(500);
}

/** Runs a command; keystrokes only go out once the palette lists it, so none can reach an editor. */
async function runCommand(page: Page, title: string): Promise<void> {
  await palette(page, title);
  await page.locator('.quick-input-list .monaco-list-row', { hasText: title }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  // Some layout commands (maximize) leave the palette showing; every other one has closed it.
  if (await page.locator('.quick-input-widget').isVisible()) {
    await page.keyboard.press('Escape');
  }
  await page.locator('.quick-input-widget').waitFor({ state: 'hidden' });
}

/** Quick Open; waits until the list has filtered down to `name` before accepting. */
async function openFile(page: Page, name: string): Promise<void> {
  await page.keyboard.press('Control+P');
  await page.keyboard.type(name);
  await page.locator('.quick-input-list .monaco-list-row', { hasText: name }).first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.tab.active', { hasText: name }).waitFor();
  await page.locator('.editor-instance .monaco-editor').first().click(); // give it focus
}

/** The webview that holds the React Flow graph (nested iframes, so look through every frame). */
async function graphFrame(page: Page): Promise<Frame> {
  for (let i = 0; i < 100; i++) {
    for (const frame of page.frames()) {
      if (
        (await frame
          .locator('.react-flow__node')
          .count()
          .catch(() => 0)) > 0
      ) {
        return frame;
      }
    }
    await page.waitForTimeout(200);
  }
  throw new Error('visual data map did not render');
}

/** Starts BW-Hierarchical in the real Soar kernel and stops after a few decision cycles. */
/** Closes every editor tab (the palette command did not reliably close the graph panels). */
async function closeAllEditors(page: Page): Promise<void> {
  while ((await page.locator('.tab').count()) > 0) {
    await page.locator('.tab').first().click();
    await page.keyboard.press('Control+W');
    await page.waitForTimeout(200);
  }
}

/** Closes the tabs whose title contains one of `titles` (those that are open). */
async function closeTabs(page: Page, titles: string[]): Promise<void> {
  for (const title of titles) {
    const tab = page.locator('.tab', { hasText: title }).first();
    if ((await tab.count()) > 0) {
      await tab.click();
      await page.keyboard.press('Control+W');
    }
  }
}

const callStackState = (page: Page) => page.locator('.pane-header', { hasText: 'Call Stack' });

async function startAgent(page: Page): Promise<void> {
  await runCommand(page, 'Soar: Start Agent and Debug');
  await page.locator('.debug-toolbar').waitFor({ timeout: 60000 });
  await callStackState(page)
    .filter({ hasText: /paused/i })
    .waitFor();
  for (let i = 0; i < STEPS; i++) {
    await page.locator('.debug-toolbar .codicon-debug-step-over').click();
    await page.waitForTimeout(1000); // adapter refreshes variables/graphs after each stop
    await callStackState(page)
      .filter({ hasText: /paused/i })
      .waitFor();
  }
  await page.waitForTimeout(2000);
  if (await page.locator('.part.auxiliarybar').isVisible()) {
    await runCommand(page, 'Toggle Secondary Side Bar Visibility');
  }
}

const debugScenes: Scene[] = process.env.SOAR_EXECUTABLE
  ? [
      {
        name: 'debug',
        run: async (page, shot) => {
          await closeAllEditors(page);
          await startAgent(page);
          // The i1/<o> graphs are tiny; the goal-stack graph is the interesting one.
          await closeTabs(page, ['WM: i1', 'WM: <o>']);
          await page.locator('.tab', { hasText: 'WM: <s>' }).first().click();
          await runCommand(page, 'View: Show Run and Debug');
          await page.waitForTimeout(1000);
          await shot();
        },
      },
      {
        name: 'working-memory',
        run: async (page, shot) => {
          // Keep only the goal-stack graph, so it fills the editor area.
          for (const other of ['Soar Datamap', 'WM: i1', 'WM: <o>']) {
            const tab = page.locator('.tab', { hasText: other }).first();
            if ((await tab.count()) > 0) {
              await tab.click();
              await page.keyboard.press('Control+W');
            }
          }
          await page.locator('.tab', { hasText: 'WM: <s>' }).first().click();
          const frame = await graphFrame(page);
          await frame.locator('.react-flow__controls-fitview').click();
          await page.waitForTimeout(1500);
          await shot();
          await page.locator('.debug-toolbar .codicon-debug-stop').click();
          await page.locator('.debug-toolbar').waitFor({ state: 'hidden' });
        },
      },
    ]
  : [];

const scenes: Scene[] = [
  {
    name: 'commands',
    run: async (page, shot) => {
      await palette(page, 'Soar');
      await shot();
      await page.keyboard.press('Escape');
    },
  },
  {
    name: 'datamap-tree',
    run: async (page, shot) => {
      await runCommand(page, 'View: Show Soar');
      await page.locator('.pane-header', { hasText: 'Datamap' }).first().waitFor();
      await page.waitForTimeout(1500);
      await shot();
    },
  },
  {
    name: 'visual-data-map',
    run: async (page, shot) => {
      await runCommand(page, 'Show Visual Data Map');
      await graphFrame(page);
      await page.waitForTimeout(1500); // first fit-to-view animation
      await shot();
    },
  },
  ...debugScenes,
  {
    name: 'problems',
    run: async (page, shot) => {
      await closeAllEditors(page); // a graph webview would swallow the Quick Open keystroke
      fs.appendFileSync(path.join(workspaceDir, BROKEN_FILE), BROKEN_RULE);
      await openFile(page, 'open-gripper.soar');
      await runCommand(page, 'Validate Against Datamap');
      await runCommand(page, 'View: Focus Problems');
      await page.locator('.markers-panel .monaco-list-row').first().waitFor();
      await shot();
    },
  },
];

function prepare(theme: keyof typeof THEMES): { workspace: string; userData: string } {
  const root = path.join(scratch, theme);
  fs.rmSync(root, { recursive: true, force: true });
  const workspace = path.join(root, 'BW-Hierarchical');
  fs.cpSync(fixture, workspace, {
    recursive: true,
    filter: source => path.basename(source) !== '.vscode',
  });
  // _firstload.soar does `pushd ../../default`: the shared Soar library must sit beside the project.
  fs.cpSync(path.join(fixture, '../default'), path.join(root, 'default'), { recursive: true });
  workspaceDir = workspace;

  const userData = path.join(root, 'user-data');
  fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
  fs.writeFileSync(
    path.join(userData, 'User/settings.json'),
    JSON.stringify(
      {
        'workbench.colorTheme': THEMES[theme],
        'window.zoomLevel': 0,
        'workbench.startupEditor': 'none',
        'workbench.tips.enabled': false,
        'security.workspace.trust.enabled': false,
        'telemetry.telemetryLevel': 'off',
        'update.mode': 'none',
        'chat.disableAIFeatures': true,
        'editor.fontFamily': 'DejaVu Sans Mono',
        ...(process.env.SOAR_EXECUTABLE
          ? { 'soar-dev-tools.executablePath.linux': process.env.SOAR_EXECUTABLE }
          : {}),
      },
      null,
      2
    )
  );
  return { workspace, userData };
}

async function takeScreenshots(executablePath: string, theme: keyof typeof THEMES) {
  const { workspace, userData } = prepare(theme);
  const env = { ...process.env } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE; // would start plain Node instead of the editor

  const app: ElectronApplication = await electron.launch({
    executablePath,
    env,
    args: [
      workspace,
      `--extensionDevelopmentPath=${repoRoot}`,
      `--user-data-dir=${userData}`,
      `--extensions-dir=${path.join(userData, 'extensions')}`,
      '--disable-gpu',
      '--no-sandbox',
      `--force-device-scale-factor=${SCALE}`,
      '--disable-dev-shm-usage',
      '--skip-welcome',
      '--skip-release-notes',
    ],
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height);
    }, WINDOW);
    await page.locator('.monaco-workbench').waitFor();
    await page.waitForTimeout(3000); // extension activation + project load
    await runCommand(page, 'Notifications: Clear All Notifications');

    fs.mkdirSync(outDir, { recursive: true });
    for (const scene of scenes) {
      if ((await page.locator('.tab.dirty').count()) > 0) {
        throw new Error(`an editor was modified before "${scene.name}"; keystrokes went astray`);
      }
      const file = path.join(outDir, `${scene.name}-${theme}.png`);
      await scene.run(page, async () => {
        if (scene.name !== 'commands') {
          // Toasts such as "Loaded datamap" would cover the bottom-right corner.
          await runCommand(page, 'Notifications: Clear All Notifications');
        }
        await page.screenshot({ path: file });
        // PNG header: width and height are big-endian uint32 at bytes 16 and 20.
        const header = fs.readFileSync(file).subarray(0, 24);
        const [width, height] = [header.readUInt32BE(16), header.readUInt32BE(20)];
        if (width < MIN_PIXELS.width || height < MIN_PIXELS.height) {
          throw new Error(
            `${file} is ${width}x${height}, below ${MIN_PIXELS.width}x${MIN_PIXELS.height}`
          );
        }
        console.log(`wrote ${path.relative(repoRoot, file)}`);
      });
    }
    if ((await page.locator('.tab.dirty').count()) > 0) {
      throw new Error('an editor was modified; keystrokes went astray');
    }
  } finally {
    await app.close();
  }
}

async function main() {
  const executablePath = await downloadAndUnzipVSCode(VSCODE_VERSION);
  for (const theme of Object.keys(THEMES) as (keyof typeof THEMES)[]) {
    await takeScreenshots(executablePath, theme);
  }
}

main().catch(err => {
  console.error('Failed to take screenshots:', err);
  process.exit(1);
});
