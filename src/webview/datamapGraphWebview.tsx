/**
 * Browser-side entry of the visual data map and working-memory panels. Bundled by esbuild
 * (platform: browser, format: iife) into dist/datamapGraphWebview.{js,css}; the canvas
 * itself is `graphCanvas.tsx`.
 */

import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import type { DatamapGraph } from '../datamap/datamapGraph.js';
import type { GraphUsage } from '../datamap/datamapGraphUsage.js';
import { GraphCanvas, type ViewSettings } from './graphCanvas.js';
import { post } from './vscodeApi.js';

function App() {
  const [graph, setGraph] = useState<DatamapGraph | null | undefined>(undefined);
  const [usage, setUsage] = useState<GraphUsage | null>(null);
  const [settings, setSettings] = useState<ViewSettings>({ showRuleUsage: true, tidyEdges: true });
  const [emptyMessage, setEmptyMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'graph') {
        setGraph(event.data.graph as DatamapGraph | null);
        setEmptyMessage(event.data.emptyMessage as string | undefined);
      } else if (event.data?.type === 'settings') {
        setSettings({
          showRuleUsage: event.data.showRuleUsage !== false,
          tidyEdges: event.data.tidyEdges !== false,
        });
      } else if (event.data?.type === 'usage') {
        setUsage(event.data.usage as GraphUsage | null);
      }
    };
    window.addEventListener('message', onMessage);
    post({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (graph === undefined) {
    return null;
  }
  if (graph === null) {
    return (
      <div className="empty">
        {emptyMessage ?? 'No active Soar project. Select one with “Soar: Select Project”.'}
      </div>
    );
  }
  return (
    <ReactFlowProvider>
      <GraphCanvas graph={graph} usage={usage} settings={settings} />
    </ReactFlowProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
