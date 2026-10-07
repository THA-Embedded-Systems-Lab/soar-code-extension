import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SoarMcpCore } from '../../../src/mcp/soarMcpCore.js';

suite('MCP promote operator to high-level', () => {
  async function makeProject(): Promise<{ projectFile: string; root: string }> {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'soar-mcp-promote-'));
    const projectFile = path.join(root, 'agent.vsa.json');
    const project = {
      version: '6',
      datamap: { rootId: '0', vertices: [{ id: '0', type: 'SOAR_ID', outEdges: [] }] },
      layout: { id: 'root', type: 'OPERATOR_ROOT', name: 'agent', folder: 'agent', children: [] },
    };
    await fs.promises.mkdir(path.join(root, 'agent'), { recursive: true });
    await fs.promises.writeFile(projectFile, JSON.stringify(project, null, 2), 'utf-8');
    return { projectFile, root };
  }

  test('promotes an OPERATOR, then sub-operators can be added under it', async () => {
    const { projectFile, root } = await makeProject();
    const core = new SoarMcpCore();
    const op = await core.addLayoutOperator({
      projectFile,
      parentNodeId: 'root',
      operatorName: 'solve',
    });

    // A plain operator cannot take children yet.
    await assert.rejects(
      core.addLayoutOperator({ projectFile, parentNodeId: op.nodeId, operatorName: 'inner' })
    );

    const result = await core.promoteLayoutOperator({ projectFile, nodeId: op.nodeId });
    assert.strictEqual(result.alreadyHighLevel, false);
    assert.strictEqual(result.name, 'solve');
    assert.ok(result.substateDatamapId);
    assert.ok(fs.existsSync(path.join(root, 'agent', 'solve', 'elaborations.soar')));
    assert.ok(fs.existsSync(path.join(root, 'agent', 'solve', 'solve_source.soar')));
    // The operator's own file stays at the parent level.
    assert.ok(fs.existsSync(op.filePath));

    const saved = JSON.parse(await fs.promises.readFile(projectFile, 'utf-8'));
    const node = saved.layout.children.find((n: any) => n.id === op.nodeId);
    assert.strictEqual(node.type, 'HIGH_LEVEL_OPERATOR');
    assert.strictEqual(node.dmId, result.substateDatamapId);
    const substate = saved.datamap.vertices.find((v: any) => v.id === result.substateDatamapId);
    assert.ok(substate.outEdges.some((e: any) => e.name === 'superstate'));

    // The previously impossible step now works.
    const inner = await core.addLayoutOperator({
      projectFile,
      parentNodeId: op.nodeId,
      operatorName: 'inner',
    });
    assert.ok(inner.nodeId);
  });

  test('is idempotent and rejects unknown or non-operator nodes', async () => {
    const { projectFile } = await makeProject();
    const core = new SoarMcpCore();
    const op = await core.addLayoutOperator({
      projectFile,
      parentNodeId: 'root',
      operatorName: 'solve',
    });
    await core.promoteLayoutOperator({ projectFile, nodeId: op.nodeId });
    const again = await core.promoteLayoutOperator({ projectFile, nodeId: op.nodeId });
    assert.strictEqual(again.alreadyHighLevel, true);

    await assert.rejects(core.promoteLayoutOperator({ projectFile, nodeId: 'nope' }), /not found/);
    await assert.rejects(
      core.promoteLayoutOperator({ projectFile, nodeId: 'root' }),
      /only plain OPERATOR/
    );
  });
});
