import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SoarMcpCore } from '../../../src/mcp/soarMcpCore.js';
import { ProjectCreator } from '../../../src/layout/projectCreator.js';

suite('MCP project validation against datamap', () => {
  let tmp: string;

  setup(async () => {
    tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'soar-mcp-validate-'));
  });

  teardown(async () => {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });

  test('validates files that sit in layout subfolders', async () => {
    const projectFile = await ProjectCreator.createProject({ directory: tmp, agentName: 'demo' });
    const ruleFile = path.join(tmp, 'demo', 'demo', 'initialize-demo.soar');
    await fs.promises.appendFile(
      ruleFile,
      '\nsp {demo*propose*x (state <s> ^atributo-inexistente sim) --> (<s> ^operator <o> +) (<o> ^name x)}\n'
    );

    const summary = await new SoarMcpCore().validateProjectAgainstDatamap({ projectFile });

    assert.deepStrictEqual(summary.missingFiles, []);
    const issues = Object.values(summary.issuesByFile).flat();
    assert.ok(
      issues.some(e => e.message.includes('atributo-inexistente')),
      JSON.stringify(summary.issuesByFile)
    );
  });

  test('reports layout files that do not exist instead of skipping them', async () => {
    const projectFile = await ProjectCreator.createProject({ directory: tmp, agentName: 'demo' });
    const missing = path.join('demo', 'initialize-demo.soar');
    await fs.promises.rm(path.join(path.dirname(projectFile), missing));

    const summary = await new SoarMcpCore().validateProjectAgainstDatamap({ projectFile });

    assert.deepStrictEqual(summary.missingFiles, [missing]);
    assert.ok(summary.totalIssues >= 1);
  });
});
