/**
 * Pure (no `vscode` import) resolution of layout nodes to their on-disk paths.
 *
 * Mirrors the layout rules used by `ProjectSync`: a node's `folder` extends the
 * folder chain for its children, a node's `file` lives in the node's own folder —
 * except for high-level operators, whose operator `file` stays in the *parent*
 * folder while their `folder` holds the substate files.
 */

import * as fs from 'fs';
import * as path from 'path';
import { LayoutNode, VisualSoarProject, hasChildren } from '../server/visualSoarProject.js';

export interface LayoutNodePaths {
  /** File path relative to the project directory (the `.vsa.json` location). */
  file?: string;
  /** Folder path relative to the project directory. */
  folder?: string;
}

/**
 * High-level operators (incl. impasse operators) keep their own `file` in the *parent* folder;
 * their `folder` holds the substate files.
 */
export function keepsFileInParentFolder(node: LayoutNode): boolean {
  return (
    node.type === 'HIGH_LEVEL_OPERATOR' ||
    node.type === 'HIGH_LEVEL_FILE_OPERATOR' ||
    node.type === 'HIGH_LEVEL_IMPASSE_OPERATOR'
  );
}

/**
 * `<folder>_source.soar` scripts are generated per folder and never appear in the layout tree.
 */
export function isSourceScript(filePath: string): boolean {
  return filePath.toLowerCase().endsWith('_source.soar');
}

export function buildLayoutPathIndex(project: VisualSoarProject): Map<string, LayoutNodePaths> {
  const index = new Map<string, LayoutNodePaths>();

  const visit = (node: LayoutNode, parentFolder: string): void => {
    const folder =
      'folder' in node && node.folder ? path.join(parentFolder, node.folder) : parentFolder;
    const entry: LayoutNodePaths = {};
    if ('folder' in node && node.folder) {
      entry.folder = folder;
    }
    if ('file' in node && node.file) {
      entry.file = path.join(keepsFileInParentFolder(node) ? parentFolder : folder, node.file);
    }
    index.set(node.id, entry);
    if (hasChildren(node) && node.children) {
      for (const child of node.children) {
        visit(child, folder);
      }
    }
  };
  visit(project.layout, '');
  return index;
}

/**
 * Absolute path of the agent's entry script (`_firstload.soar`) as placed by the layout tree.
 * It usually sits in the root folder *below* the `.vsa.json` (`<agent>.vsa.json` next to
 * `<agent>/_firstload.soar`), so it cannot be derived from the project file's directory.
 * Returns undefined when the layout has no such file.
 */
export function findEntryScript(
  project: VisualSoarProject,
  projectDir: string
): string | undefined {
  const index = buildLayoutPathIndex(project);
  const stack: LayoutNode[] = [project.layout];
  while (stack.length > 0) {
    const node = stack.pop()!;
    const file = index.get(node.id)?.file;
    if (file && path.basename(file).toLowerCase() === '_firstload.soar') {
      return path.join(projectDir, file);
    }
    if (hasChildren(node) && node.children) {
      stack.push(...node.children);
    }
  }
  return undefined;
}

/**
 * The script that actually loads the whole agent: `<project>.soar` next to `<project>.vsa.json`
 * (it does `pushd <folder>` / `source <project>_source.soar` / `popd`). `_firstload.soar` is only
 * the first file *that* script sources (settings such as `learn --off`), so sourcing it alone
 * loads no productions. Returns undefined when the file does not exist.
 */
export function findLoaderScript(projectFile: string): string | undefined {
  const loader = path.join(
    path.dirname(projectFile),
    `${path.basename(projectFile, '.vsa.json')}.soar`
  );
  return fs.existsSync(loader) ? loader : undefined;
}
