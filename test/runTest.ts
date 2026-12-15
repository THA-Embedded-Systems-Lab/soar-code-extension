/**
 * Test runner for VS Code extension integration tests
 * Launches VS Code extension host and runs integration tests
 */

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { runTests } from '@vscode/test-electron';

async function main() {
  try {
    // The folder containing the Extension Manifest package.json
    const extensionDevelopmentPath = path.resolve(__dirname, '../../');

    // The path to the extension test runner script
    const extensionTestsPath = path.resolve(__dirname, './integration/index.js');

    // The test workspace is a fresh copy, so tests can add/delete project files without
    // touching the Agents submodule. It must exist: newer VS Code CLI treats a missing
    // first positional arg as a script path and crashes.
    // __dirname is out/test, so repo root is ../..
    const fixturePath = path.resolve(__dirname, '../../test/legacy-agents/Agents/BW-Hierarchical');
    const testWorkspacePath = path.resolve(
      __dirname,
      '../../.vscode-test/workspace/BW-Hierarchical'
    );
    fs.rmSync(testWorkspacePath, { recursive: true, force: true });
    fs.cpSync(fixturePath, testWorkspacePath, {
      recursive: true,
      filter: source => path.basename(source) !== '.vscode',
    });

    // Download VS Code, unzip it and run the integration tests
    await runTests({
      extensionDevelopmentPath,
      extensionTestsPath,
      launchArgs: [
        testWorkspacePath,
        '--disable-extensions', // Disable other extensions
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        // No window on Linux: webviews stop rendering while their window is hidden, which made
        // the graph tests time out depending on what else was on screen.
        ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : []),
      ],
    });
  } catch (err) {
    console.error('Failed to run integration tests:', err);
    process.exit(1);
  }
}

main();
