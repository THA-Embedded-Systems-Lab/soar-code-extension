import * as assert from 'assert';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { ProjectLoader } from '../../src/server/projectLoader.js';
import { ProjectSync } from '../../src/layout/projectSync.js';

const agents = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../legacy-agents/Agents'
);

suite('Orphaned file detection ignores generated scripts', () => {
  const orphansOf = async (agent: string): Promise<string[]> => {
    const ctx = await new ProjectLoader().loadProject(
      path.join(agents, agent, `${agent}.vsa.json`)
    );
    return (await ProjectSync.findOrphanedFiles(ctx)).map(f => f.relativePath);
  };

  test('*_source.soar scripts and the <project>.soar loader are not orphans', async () => {
    const orphans = await orphansOf('BW-Hierarchical');
    assert.deepStrictEqual(
      orphans.filter(f => f.endsWith('_source.soar') || f === 'BW-Hierarchical.soar'),
      []
    );
  });

  test('high-level impasse operator file in its parent folder is neither orphan nor missing', async () => {
    const dir = 'eight-puzzle';
    const ctx = await new ProjectLoader().loadProject(path.join(agents, dir, `${dir}.vsa.json`));
    const orphans = (await ProjectSync.findOrphanedFiles(ctx)).map(f => f.relativePath);
    const missing = (await ProjectSync.findMissingFiles(ctx)).map(f => f.relativePath);
    const file = path.join(dir, 'Impasse__Operator_Tie.soar');
    assert.ok(!orphans.includes(file), `${file} reported as orphan`);
    assert.ok(!missing.some(m => m.endsWith('Impasse__Operator_Tie.soar')), 'reported missing');
  });
});
