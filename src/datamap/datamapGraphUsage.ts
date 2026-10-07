/**
 * Pure (no `vscode` import) rule-usage overlay for the visual data map: for each
 * datamap attribute row, whether rules test and/or create it, and which rules.
 * Row keys equal `GraphRow.id` (`<vertexId>::<attribute>::<targetId>`).
 *
 * Matching is by attribute *name* (same heuristic as `DatamapUsageAnalyzer`), so
 * two datamap attributes sharing a name show the same references.
 */

import { DMVertex, VisualSoarProject } from '../server/visualSoarProject.js';
import { SoarDocument } from '../server/soarTypes.js';
import {
  ARCHITECTURAL_ATTRIBUTES,
  AttributeReference,
  DatamapUsageAnalyzer,
} from './datamapUsage.js';

export type RowUsageStatus =
  | 'ok' // tested and created
  | 'tested-not-created'
  | 'created-not-tested'
  | 'unused' // neither tested nor created
  | 'architectural'; // supplied by the Soar architecture; never reported

export interface NameReferences {
  tested: AttributeReference[];
  created: AttributeReference[];
}

export interface GraphUsage {
  /** Row id → usage status. */
  status: Record<string, RowUsageStatus>;
  /** Attribute name → productions testing/creating it (only names present in the datamap). */
  byName: Record<string, NameReferences>;
}

export function buildGraphUsage(
  project: VisualSoarProject,
  datamapIndex: Map<string, DMVertex>,
  documents: SoarDocument[]
): GraphUsage {
  const report = DatamapUsageAnalyzer.analyzeDatamapUsage(project, datamapIndex, documents);
  const key = (i: { parentVertexId: string; attributeName: string; targetVertexId: string }) =>
    `${i.parentVertexId}::${i.attributeName}::${i.targetVertexId}`;
  const unused = new Set(report.neverTestedOrCreated.map(key));
  const testedNotCreated = new Set(report.testedNotCreated.map(key));
  const createdNotTested = new Set(report.createdNotTested.map(key));

  const references = DatamapUsageAnalyzer.collectAttributeReferences(documents);
  const status: Record<string, RowUsageStatus> = {};
  const byName: Record<string, NameReferences> = {};

  for (const vertex of project.datamap.vertices) {
    if (vertex.type !== 'SOAR_ID') {
      continue;
    }
    for (const edge of vertex.outEdges ?? []) {
      const id = `${vertex.id}::${edge.name}::${edge.toId}`;
      status[id] = ARCHITECTURAL_ATTRIBUTES.has(edge.name)
        ? 'architectural'
        : unused.has(id)
          ? 'unused'
          : testedNotCreated.has(id)
            ? 'tested-not-created'
            : createdNotTested.has(id)
              ? 'created-not-tested'
              : 'ok';
      if (!byName[edge.name]) {
        byName[edge.name] = {
          tested: references.tested.get(edge.name) ?? [],
          created: references.created.get(edge.name) ?? [],
        };
      }
    }
  }
  return { status, byName };
}
