/**
 * Promote a plain OPERATOR layout node to a HIGH_LEVEL_OPERATOR: creates the
 * operator's folder with `elaborations.soar` + `<name>_source.soar`, builds a
 * fresh substate datamap vertex, and swaps the layout node in place.
 *
 * Pure (no `vscode` import) so it runs in both the extension host
 * (`LayoutOperations`) and the standalone MCP process (`SoarMcpCore`). Both pass
 * their own path/ID helpers via {@link PromotionDeps}.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  HighLevelOperatorNode,
  LayoutNode,
  ProjectContext,
  VisualSoarProject,
  hasChildren,
} from '../server/visualSoarProject.js';
import { generateVertexId } from '../server/idGeneration.js';
import { SourceScriptManager } from './sourceScriptManager.js';

export interface PromotionDeps {
  findParentId(projectContext: ProjectContext, nodeId: string): string | null;
  /** Project-relative folder path of a node (`''` for the project root). */
  getNodeFolderPath(projectContext: ProjectContext, nodeId: string): string;
  resolveFolderAbsolute(workspaceFolder: string, relativeFolderPath: string): string;
  generateNodeId(project: VisualSoarProject): string;
  saveProject(projectContext: ProjectContext): Promise<void>;
}

export type PromotionResult =
  { ok: true; node: HighLevelOperatorNode } | { ok: false; error: string };

export async function promoteOperatorToHighLevel(
  projectContext: ProjectContext,
  operatorNodeId: string,
  deps: PromotionDeps
): Promise<PromotionResult> {
  const operatorNode = projectContext.layoutIndex.get(operatorNodeId);

  if (!operatorNode) {
    return { ok: false, error: `Layout node '${operatorNodeId}' not found` };
  }
  if (operatorNode.type !== 'OPERATOR') {
    return {
      ok: false,
      error: `Node '${operatorNode.id}' is of type ${operatorNode.type}; only plain OPERATOR nodes can be promoted`,
    };
  }

  const workspaceFolder = path.dirname(projectContext.projectFile);
  const operatorName = operatorNode.name;

  // Get the parent folder path to know where to create the new folder
  const parentId = deps.findParentId(projectContext, operatorNodeId);
  if (!parentId) {
    return { ok: false, error: 'Cannot find parent node' };
  }
  const parentFolderPath = deps.getNodeFolderPath(projectContext, parentId);
  const oldFile = operatorNode.file; // This is relative to parent

  // New folder path (relative to parent)
  const newFolderRelative = operatorName; // Just the folder name
  const newFullFolderPath = path.join(workspaceFolder, parentFolderPath, newFolderRelative);

  // Check if folder already exists
  if (fs.existsSync(newFullFolderPath)) {
    return { ok: false, error: `Folder already exists: ${newFolderRelative}` };
  }

  // Create folder structure
  await fs.promises.mkdir(newFullFolderPath, { recursive: true });

  // DO NOT move the original operator file - it stays at the parent level
  // The original file contains propose/apply rules that fire on the parent state
  // The folder contains substate-specific files

  // Update source references:
  // Remove reference to the plain .soar file
  const parentFolderAbsolute = deps.resolveFolderAbsolute(workspaceFolder, parentFolderPath);
  await SourceScriptManager.removeReference(parentFolderAbsolute, oldFile);

  // Add reference to the operator file (keep it) AND the _source file in the folder
  await SourceScriptManager.appendReference(parentFolderAbsolute, oldFile);
  const newSourceReference = path.join(newFolderRelative, `${operatorName}_source.soar`);
  await SourceScriptManager.appendReference(parentFolderAbsolute, newSourceReference);

  // Create elaborations file (matching VisualSoar's behavior)
  const elabFile = 'elaborations.soar'; // Relative to the operator folder
  const elabContent = ''; // Empty file like VisualSoar
  await fs.promises.writeFile(path.join(newFullFolderPath, elabFile), elabContent, 'utf-8');

  // Create source file for loading
  const sourceFile = `${operatorName}_source.soar`;
  const sourceContent = `source elaborations.soar\n`;
  await fs.promises.writeFile(path.join(newFullFolderPath, sourceFile), sourceContent, 'utf-8');

  // Create a NEW datamap vertex for the substate (don't reuse the operator's dmId)
  // The operator vertex stays connected to the parent state via ^operator edge
  // The substate vertex is the state that is selected when the operator applies
  const dmId = generateVertexId(projectContext.project.datamap.vertices.map(vertex => vertex.id));
  const dmVertex: any = {
    id: dmId,
    type: 'SOAR_ID',
    outEdges: [],
  };
  projectContext.project.datamap.vertices.push(dmVertex);
  projectContext.datamapIndex.set(dmId, dmVertex);

  // Ensure the datamap has complete substate structure
  if (!dmVertex.outEdges) {
    dmVertex.outEdges = [];
  }

  // Helper to check if edge exists
  const hasEdge = (name: string) => dmVertex.outEdges?.some((e: any) => e.name === name);

  // Add ^name edge (create new enumeration for each state/operator)
  if (!hasEdge('name')) {
    const nameEnumId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const nameEnum: any = {
      id: nameEnumId,
      type: 'ENUMERATION',
      choices: [operatorName],
    };
    projectContext.project.datamap.vertices.push(nameEnum);
    projectContext.datamapIndex.set(nameEnumId, nameEnum);
    dmVertex.outEdges.push({ name: 'name', toId: nameEnumId });
  }

  // Add ^type state (create new enumeration for each state, don't reuse)
  if (!hasEdge('type')) {
    const stateEnumId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const stateEnumVertex: any = {
      id: stateEnumId,
      type: 'ENUMERATION',
      choices: ['state'],
    };
    projectContext.project.datamap.vertices.push(stateEnumVertex);
    projectContext.datamapIndex.set(stateEnumId, stateEnumVertex);
    dmVertex.outEdges.push({ name: 'type', toId: stateEnumVertex.id });
  }

  // Add ^superstate pointing to root
  if (!hasEdge('superstate')) {
    const rootId = projectContext.project.datamap.rootId;
    dmVertex.outEdges.push({ name: 'superstate', toId: rootId });
  }

  // Add ^top-state pointing to root
  if (!hasEdge('top-state')) {
    const rootId = projectContext.project.datamap.rootId;
    dmVertex.outEdges.push({ name: 'top-state', toId: rootId });
  }

  // Add ^impasse
  if (!hasEdge('impasse')) {
    const impasseEnumId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const impasseEnum: any = {
      id: impasseEnumId,
      type: 'ENUMERATION',
      choices: ['conflict', 'constraint-failure', 'no-change', 'tie'],
    };
    projectContext.project.datamap.vertices.push(impasseEnum);
    projectContext.datamapIndex.set(impasseEnumId, impasseEnum);
    dmVertex.outEdges.push({ name: 'impasse', toId: impasseEnumId });
  }

  // Add ^choices
  if (!hasEdge('choices')) {
    const choicesEnumId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const choicesEnum: any = {
      id: choicesEnumId,
      type: 'ENUMERATION',
      choices: ['constraint-failure', 'multiple', 'none'],
    };
    projectContext.project.datamap.vertices.push(choicesEnum);
    projectContext.datamapIndex.set(choicesEnumId, choicesEnum);
    dmVertex.outEdges.push({ name: 'choices', toId: choicesEnumId });
  }

  // Add ^quiescence
  if (!hasEdge('quiescence')) {
    const quiescenceEnumId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const quiescenceEnum: any = {
      id: quiescenceEnumId,
      type: 'ENUMERATION',
      choices: ['t'],
    };
    projectContext.project.datamap.vertices.push(quiescenceEnum);
    projectContext.datamapIndex.set(quiescenceEnumId, quiescenceEnum);
    dmVertex.outEdges.push({ name: 'quiescence', toId: quiescenceEnumId });
  }

  // Add ^epmem
  if (!hasEdge('epmem')) {
    const epmemId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const epmemCommandId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const epmemPresentIdId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const epmemResultId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );

    const epmemVertex: any = {
      id: epmemId,
      type: 'SOAR_ID',
      outEdges: [
        { name: 'command', toId: epmemCommandId },
        { name: 'present-id', toId: epmemPresentIdId },
        { name: 'result', toId: epmemResultId },
      ],
    };
    const epmemCommandVertex: any = { id: epmemCommandId, type: 'SOAR_ID', outEdges: [] };
    const epmemPresentIdVertex: any = { id: epmemPresentIdId, type: 'INTEGER' };
    const epmemResultVertex: any = { id: epmemResultId, type: 'SOAR_ID', outEdges: [] };

    projectContext.project.datamap.vertices.push(epmemVertex);
    projectContext.project.datamap.vertices.push(epmemCommandVertex);
    projectContext.project.datamap.vertices.push(epmemPresentIdVertex);
    projectContext.project.datamap.vertices.push(epmemResultVertex);
    projectContext.datamapIndex.set(epmemId, epmemVertex);
    projectContext.datamapIndex.set(epmemCommandId, epmemCommandVertex);
    projectContext.datamapIndex.set(epmemPresentIdId, epmemPresentIdVertex);
    projectContext.datamapIndex.set(epmemResultId, epmemResultVertex);

    dmVertex.outEdges.push({ name: 'epmem', toId: epmemId });
  }

  // Add ^smem
  if (!hasEdge('smem')) {
    const smemId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const smemCommandId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const smemResultId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );

    const smemVertex: any = {
      id: smemId,
      type: 'SOAR_ID',
      outEdges: [
        { name: 'command', toId: smemCommandId },
        { name: 'result', toId: smemResultId },
      ],
    };
    const smemCommandVertex: any = { id: smemCommandId, type: 'SOAR_ID', outEdges: [] };
    const smemResultVertex: any = { id: smemResultId, type: 'SOAR_ID', outEdges: [] };

    projectContext.project.datamap.vertices.push(smemVertex);
    projectContext.project.datamap.vertices.push(smemCommandVertex);
    projectContext.project.datamap.vertices.push(smemResultVertex);
    projectContext.datamapIndex.set(smemId, smemVertex);
    projectContext.datamapIndex.set(smemCommandId, smemCommandVertex);
    projectContext.datamapIndex.set(smemResultId, smemResultVertex);

    dmVertex.outEdges.push({ name: 'smem', toId: smemId });
  }

  // Add ^reward-link
  if (!hasEdge('reward-link')) {
    const rewardLinkId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const rewardId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );
    const rewardValueId = generateVertexId(
      projectContext.project.datamap.vertices.map(vertex => vertex.id)
    );

    const rewardLinkVertex: any = {
      id: rewardLinkId,
      type: 'SOAR_ID',
      outEdges: [{ name: 'reward', toId: rewardId }],
    };
    const rewardVertex: any = {
      id: rewardId,
      type: 'SOAR_ID',
      outEdges: [{ name: 'value', toId: rewardValueId }],
    };
    const rewardValueVertex: any = { id: rewardValueId, type: 'FLOAT' };

    projectContext.project.datamap.vertices.push(rewardLinkVertex);
    projectContext.project.datamap.vertices.push(rewardVertex);
    projectContext.project.datamap.vertices.push(rewardValueVertex);
    projectContext.datamapIndex.set(rewardLinkId, rewardLinkVertex);
    projectContext.datamapIndex.set(rewardId, rewardVertex);
    projectContext.datamapIndex.set(rewardValueId, rewardValueVertex);

    dmVertex.outEdges.push({ name: 'reward-link', toId: rewardLinkId });
  }

  // Convert to HIGH_LEVEL_OPERATOR (matching VisualSoar's structure)
  // The operator .soar file stays at parent level with propose/apply rules
  // The folder contains substate-specific files
  const highLevelNode: HighLevelOperatorNode = {
    type: 'HIGH_LEVEL_OPERATOR',
    id: operatorNode.id,
    name: operatorName,
    file: oldFile, // Keep the original file reference (stays at parent level)
    dmId: dmId!,
    folder: newFolderRelative, // Relative to parent: operator-name/
    children: [
      {
        type: 'FILE_OPERATOR',
        id: deps.generateNodeId(projectContext.project),
        name: 'elaborations',
        file: elabFile, // Relative to this node's folder: elaborations.soar
      },
    ],
  };

  // Replace the node in the parent's children
  const parent = projectContext.layoutIndex.get(parentId);
  if (parent && hasChildren(parent) && parent.children) {
    const index = parent.children.findIndex((n: LayoutNode) => n.id === operatorNodeId);
    if (index !== -1) {
      parent.children[index] = highLevelNode;
    }
  }

  // Update in the index
  projectContext.layoutIndex.set(operatorNodeId, highLevelNode);

  // Save project
  await deps.saveProject(projectContext);

  return { ok: true, node: highLevelNode };
}
