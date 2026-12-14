# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) and other coding
agents when working in this repository. It is the single authoritative index
for the project — there is no separate `llm.txt` or `AGENTS.md`.

## Mandatory: keep this file in sync

`CLAUDE.md` is the project index. Treat it as an index, not a dump: every
section should answer "where to look" + "what it does". Whenever you change
architecture, commands, settings, file locations, feature behavior, MCP tools,
validation behavior, or test layout, you **must** update `CLAUDE.md` in the same
change.

Update `CLAUDE.md` if any of these change:

- new feature/module added or removed
- files moved/renamed
- command IDs or settings added/changed/removed
- MCP tools/schemas/names/logging changed
- data persistence locations changed (`.vscode/*`, project file semantics)
- build/test commands or test structure changed

How to update: scan the affected files in `src/`, `package.json`, and `test/`;
update only the relevant sections; keep file paths and behavior summaries
correct; avoid speculative or outdated statements. If uncertain, state the
assumption explicitly rather than leaving stale content. For MCP, point to the
canonical files (`src/mcp/soarMcpTools.ts`, `src/mcp/soarMcpServer.ts`,
`src/mcp/soarMcpCore.ts`, `src/mcp/mcpRegistration.ts`) instead of duplicating
full contracts.

## What this extension does

Soar language support in VS Code with:

- syntax highlighting
- language server integration
- datamap editing and validation
- VisualSoar project structure editing
- project creation/sync/validation
- MCP server for LLM/agent workflows
- socket-based debug adapter integration for remote Soar kernel control (SML XML)

## Commands

```bash
npm install           # Install dependencies
npm run compile       # Type-check + bundle all entry points to dist/
npm run watch         # Watch mode (runs esbuild watch + tsc watch in parallel)
npm run lint          # ESLint on src/
npm run lint:fix      # ESLint with auto-fix
npm run format        # Prettier on src/, *.md, *.json
npm run format:check  # Check formatting without writing
npm test              # Unit tests (mocha, no VS Code required) — fast feedback loop
npm run test:ci       # Integration tests (headless VS Code environment)
npm run package       # Production build
npm run vsce:package  # Package as .vsix
npm run changelog     # Regenerate CHANGELOG.md from git history (git-cliff)
```

### Cutting a release

Releases are tag-driven. Run one of:

```bash
npm version patch   # or: minor | major | <explicit version>
```

This triggers the npm version lifecycle:

- `preversion` — runs `npm run lint && npm test`
- bumps `package.json`/`package-lock.json`
- `version` — regenerates `CHANGELOG.md` via `git-cliff --tag <new version>` and stages it into the version commit
- npm creates the commit + tag (no `v` prefix; enforced by `.npmrc` `tag-version-prefix=""` so tags match the CI `*.*.*` trigger)
- `postversion` — `git push --follow-tags`

Pushing the tag runs the `release` job in `.github/workflows/ci.yml`, which packages the VSIX and creates a GitHub Release with notes from `git-cliff --latest`.

Run a single unit test file:

```bash
npx mocha test/helpers/index.ts test/lsp/datamap/helpers/datamap.test.ts
```

The `--ui tdd` flag and the `--import tsx` / `--import ./test/helpers/register-vscode-mock.mjs`
preloads live in `.mocharc.json` (`node-option`), so they apply to any bare `mocha`
invocation — no `NODE_OPTIONS` env var (which breaks on Windows CI).

The pre-commit hook (`npm run precommit`) runs format, lint, and markdown lint — these are enforced before every commit.

## Build system

The project is authored as ES modules (`package.json` has `"type": "module"`, `tsconfig.json` uses `"module"`/`"moduleResolution": "NodeNext"`) — every relative import needs an explicit `.js` extension, and `__dirname`/`__filename` aren't available (use `path.dirname(fileURLToPath(import.meta.url))`, as in `src/server/projectLoader.ts`). This is unrelated to the packaged output format below — it's how the TypeScript source itself is written.

Five esbuild bundles are produced into `dist/`. The first three are still `format: 'cjs'` (VS Code's extension host loads `dist/extension.js` via `require()`, and the MCP server is spawned as a plain child process):

- `extension.js` — VS Code extension host entry (`src/extension.ts`)
- `server.js` — LSP language server (`src/server/soarLanguageServer.ts`)
- `mcpServer.js` — Standalone MCP stdio server (`src/mcp/soarMcpServer.ts`)
- `datamapGraphWebview.js` — browser bundle (`platform: 'browser'`, `format: 'iife'`, not CJS) for the visual data map webview (`src/webview/datamapGraphWebview.tsx`); bundles React, `@xyflow/react`, `@dagrejs/dagre`; also emits `dist/datamapGraphWebview.css`. Entry is `.tsx`; `tsconfig.json` has `jsx: react-jsx` and `lib` includes `DOM`. ESLint/`npm run format` only cover `*.ts`, so format `.tsx` manually with prettier.
- `goldTraceWebview.js` — browser bundle like the previous one, for the gold trace viewer (`src/webview/goldTraceWebview.tsx`); shares the graph canvas (`src/webview/graphCanvas.tsx`) and emits `dist/goldTraceWebview.css`.

`esbuild.cjs` (the build script itself is CJS, hence the `.cjs` extension — it would be treated as ESM otherwise and its top-level `require()` calls would fail) writes a `dist/package.json` with `{ "type": "commonjs" }` after every build (`distPackageJsonPlugin`), so Node treats the bundles as CJS despite the root `package.json`'s `"type": "module"`. It also defines `import.meta.url` → a `banner`-injected `importMetaUrl` const computed from the CJS wrapper's real `__filename` (esbuild does not auto-shim `import.meta.url` for `format: 'cjs'` — it warns and leaves it `{}` — so this define+banner pair is required, not optional, for `projectLoader.ts`'s schema-path resolution to work in the bundled output). `eslint.config.cjs` is likewise `.cjs` for the same require()-must-stay-CJS reason.

`tsc` (via `compile-server`) compiles everything to `out/` for type-checking. Unit tests run the TypeScript source directly via `tsx` (`--import tsx`, see the `test` script) rather than `out/` or `dist/`. The `dist/` bundles are what VS Code actually runs.

## Architecture

**`src/extension.ts`** is the single wiring point: registers all commands, wires tree view providers, sets up the LSP client, installs validation-on-save triggers (respecting `.soarignore`), registers the debug adapter for `soar-sml`, and registers the `soar.setupMcpServer` command (MCP registration is user-triggered, not automatic on activation). It also invalidates the `.soarignore` cache via a `FileSystemWatcher` + `soarIgnoreCache` module variable.

**Project state** is modeled as a `ProjectContext` (defined in `src/server/visualSoarProject.ts`), containing the parsed `.vsa.json`, a `datamapIndex: Map<string, DMVertex>`, and a `layoutIndex: Map<string, LayoutNode>`. This object is the shared currency passed across all subsystems.

### Core entry points (where to start)

- Extension entrypoint: `src/extension.ts`
- Types and project schema model: `src/server/visualSoarProject.ts`
- Project load/save + schema validation: `src/server/projectLoader.ts`
- Shared ID generation helper: `src/server/idGeneration.ts` — canonical `generateVertexId` used across datamap/layout/MCP flows

### Subsystem map

| Area                | Key files                                                                                                            | Responsibility                                                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project I/O         | `src/server/projectLoader.ts`                                                                                        | Load/save `.vsa.json`, build indices                                                                                                                                |
| Project discovery   | `src/projectManager.ts`                                                                                              | Scan for `.vsa.json`, manage active project, persist to `.vscode/soar-active-project.json`                                                                          |
| LSP server          | `src/server/soarLanguageServer.ts`, `soarParser.ts`                                                                  | Parse Soar productions, provide diagnostics                                                                                                                         |
| LSP client          | `src/client/lspClient.ts`                                                                                            | Bridge extension ↔ server                                                                                                                                           |
| Datamap tree        | `src/datamap/datamapTreeProvider.ts`                                                                                 | Tree rendering, cycle detection, search/sort                                                                                                                        |
| Datamap CRUD (core) | `src/datamap/datamapOperations.ts`                                                                                   | Pure, no-`vscode`-import CRUD logic (`deleteAttributeCore`, `removeVertexRecursive`, `saveProject`); runs in both the extension host and the standalone MCP process |
| Datamap CRUD (UI)   | `src/datamap/datamapOperationsUi.ts`                                                                                 | Interactive add/edit/delete/link flows (quick-pick/input-box prompts); imports `vscode`, so used only from `src/extension.ts`, never from MCP                       |
| Datamap validation  | `src/datamap/datamapValidator.ts`                                                                                    | Validate `.soar` files against datamap; pure logic, no `vscode` import                                                                                              |
| Datamap diagnostics | `src/datamap/datamapDiagnostics.ts`                                                                                  | Converts `ValidationError[]` to VS Code `Diagnostic[]`; imports `vscode`, extension-host-only                                                                       |
| Datamap graph view  | `src/datamap/datamapGraph.ts`, `datamapGraphUsage.ts`, `datamapGraphPanel.ts`, `src/webview/datamapGraphWebview.tsx` | Interactive visual data map (command `soar.showDatamapGraph`, "Soar: Show Visual Data Map"); see feature map                                                        |
| Datamap integrity   | `src/datamap/datamapMetadata.ts`                                                                                     | `DatamapMetadataCache.checkLinkedAttributeIntegrity` — dangling/unreachable edge detection                                                                          |
| Datamap usage       | `src/datamap/datamapUsage.ts`                                                                                        | `DatamapUsageAnalyzer.analyzeDatamapUsage` — datamap edges classified by tested/created usage across all `.soar` files (VisualSoar-style sweeps)                    |
| Layout tree         | `src/layout/layoutTreeProvider.ts`, `layoutOperations.ts`, `operatorPromotion.ts`                                    | Project structure CRUD (`operatorPromotion.ts`: pure OPERATOR → HIGH_LEVEL_OPERATOR conversion, shared with MCP)                                                    |
| Project sync        | `src/layout/projectSync.ts`                                                                                          | Find/import orphaned `.soar` files; respects `.soarignore`                                                                                                          |
| `.soarignore`       | `src/layout/soarIgnore.ts`                                                                                           | Gitignore-semantics file exclusion (`ignore` npm package)                                                                                                           |
| Project creation    | `src/layout/projectCreator.ts`                                                                                       | Creates new project, writes default `.soarignore`                                                                                                                   |
| Undo/redo           | `src/layout/undoManager.ts`                                                                                          | Undo stack for layout+datamap ops                                                                                                                                   |
| Debug adapter       | `src/debug/soarSmlDebugAdapter.ts`, `smlSocketClient.ts`                                                             | DAP↔SML XML socket bridge for live Soar kernel debugging                                                                                                            |
| Soar process launch | `src/debug/soarProcessLauncher.ts`                                                                                   | Pure (no `vscode`): builds `-l -n -p <port> -s <file>` argv, spawns the Soar CLI, waits for the SML port                                                            |
| Working memory view | `src/debug/workingMemory.ts`, `workingMemoryGraph.ts`, `workingMemoryPanel.ts`                                       | Live WM snapshot (parse `<wme>` XML) → graph model → read-only webview panel                                                                                        |
| Gold trace viewer   | `src/goldTrace/goldTracePanel.ts`, `goldHelper.ts`, `goldMarks.ts`, `src/webview/goldTraceWebview.tsx`               | View and edit explainable-soar-agents' gold traces on a snapshot's WM, episodes and SMem (command `soar.showGoldTraceViewer`); see feature map                      |
| Stop phase view     | `src/debug/stopPhaseTreeProvider.ts`                                                                                 | Sidebar for selecting Soar stop phase                                                                                                                               |
| MCP server          | `src/mcp/soarMcpServer.ts`, `soarMcpTools.ts`, `soarMcpCore.ts`                                                      | Exposes project/datamap/runtime tools over MCP stdio                                                                                                                |
| MCP registration    | `src/mcp/mcpRegistration.ts`                                                                                         | Writes MCP entry to `.vscode/mcp.json` and `.mcp.json`, run via `soar.setupMcpServer`                                                                               |
| ID generation       | `src/server/idGeneration.ts`                                                                                         | `generateVertexId()` — shared canonical hex-string ID generator                                                                                                     |

### Key design invariants

- **`generateVertexId`** from `src/server/idGeneration.ts` is the single source for new vertex/node IDs. Use it everywhere — not inline Math.random or uuid.
- **`deleteAttributeCore`** in `datamapOperations.ts` is the pure (no-UI) deletion path. Both the interactive command and MCP delegate to it.
- **`vscode` import boundary**: `datamapOperations.ts` and `datamapValidator.ts` are pure logic with no `vscode` import (so they load safely in the standalone MCP process, run via `tsx`/bundled by esbuild without a real `vscode` module present). Their interactive/VS-Code-rendering counterparts — `datamapOperationsUi.ts` (prompts/quick-picks) and `datamapDiagnostics.ts` (`Diagnostic` construction) — do import `vscode` and are wired in only from `src/extension.ts`. When adding a new datamap operation, put the core logic in the non-UI file and only the prompts/notifications in the UI file, rather than reaching for a lazy `require('vscode')`/`Proxy` shim.
- **MCP per-project serialization**: `soarMcpServer.ts` serializes concurrent tool calls per `projectFile` via `toolExecutionQueue.ts` to prevent load/modify/save races.
- **`.soarignore`**: New projects get a default `.soarignore`. Orphan-file discovery and datamap validation both respect it.
- Prefer reusing existing core logic (especially in datamap and project loader flows) rather than creating parallel implementations.

## Feature map: where to look for specific code

### Project management and active project state

- `src/projectManager.ts`
  - project discovery (`.vsa.json` scanning)
  - active project selection/restore/clear
  - active-project persistence for MCP: `.vscode/soar-active-project.json`
  - project validation diagnostics (missing/orphaned files)
  - orphaned-file diagnostics respect `.soarignore` (via `ProjectSync`)

### Datamap tree + CRUD

- `src/datamap/datamapTreeProvider.ts`
  - datamap tree rendering and root switching
  - search filter: `setSearchFilter(text)` / `searchFilter` — filters children by attribute name AND by enumeration value, so a search matches an operator's displayed `^name` (e.g. `move-block`), not just the `operator` edge name (`edgeMatchesFilter` recurses into `ENUMERATION` choices). A single persistent search field — a webview view (`soarSearch`, `src/soarSearchViewProvider.ts`) pinned to the bottom of the Soar sidebar — drives the filter on BOTH the datamap and layout (`LayoutTreeProvider.setSearchFilter`) trees at once, updating the `soar.datamapSearchActive` / `soar.layoutSearchActive` context keys. It replaces the old focus-stealing input-box popups: the `soar.searchDatamap` / `soar.clearDatamapSearch` / `soar.searchLayout` / `soar.clearLayoutSearch` commands and their toolbar buttons were removed.
  - sort: children are always sorted by type priority (SOAR_ID → ENUMERATION → INTEGER → FLOAT → STRING → JAVA_FILE) then alphabetically by display name. Operator edges are all named `operator`, so they tie-break on the operator's `^name` enumeration (via `getOperatorName`) rather than staying in datamap order. The layout tree (`layoutTreeProvider.ts`) applies the same type-then-name sort using each node's real `name`.
  - inline high-level-operator substate expansion: when setting `soar-dev-tools.datamap.expandHighLevelOperators` is `true`, a high-level operator's substate datamap (a disconnected subgraph reachable only via the layout node's `dmId`) is shown inline as a `<name> (substate)` child directly under its operator vertex, so the full datamap is navigable without switching the datamap root. Operator vertices are matched to layout `HIGH_LEVEL_OPERATOR`/`HIGH_LEVEL_FILE_OPERATOR` nodes by operator name (`buildHighLevelSubstateMap` → `highLevelSubstates`, resolved per-edge by `resolveSubstateRoot`). Default `false` for VisualSoar compatibility. The ancestor set is the cycle guard, so `^superstate`/`^top-state` back-references and nested substates are flagged `(cycle)` instead of recursing infinitely. `src/extension.ts` refreshes the tree on `onDidChangeConfiguration` for this key.
- `src/datamap/datamapOperations.ts` (pure, no `vscode` import) and `src/datamap/datamapOperationsUi.ts` (interactive, extension-host-only)
  - add/edit/delete attributes — the interactive flows (prompts, quick-picks, confirmations) live in `datamapOperationsUi.ts`; `deleteAttributeCore`/`removeVertexRecursive`/`collectSubtreeIds`/`saveProject` stay in `datamapOperations.ts` since they're also called from the MCP process
  - edit flow supports updating enumeration values (e.g., `^impasse` choices)
  - edit flow supports parent reassignment:
    - `Change Parent`: move attribute (and referenced subtree) to a new SOAR_ID parent
    - `Change Parent + Link`: move ownership and keep a linked reference on previous parent
  - linked attribute operations: `addLinkedAttribute` lets a vertex link to itself (self-referential/recursive structures, e.g. a linked-list-style `^next` pointing back to the same SOAR_ID vertex), labeled `(self)` in the picker; both `addLinkedAttribute`'s target picker and `getParentDisplayName` (used by the re-parent picker) label a shared/linked vertex using `DatamapMetadataCache.getCanonicalName`, not an ad-hoc scan for the first inbound edge — see below
  - uses shared `generateVertexId` for new datamap vertices
  - datamap persistence and metadata refresh (`DatamapOperations.saveProject`, public so `datamapOperationsUi.ts` can wrap it with a VS Code error notification on failure)
- `src/datamap/datamapMetadata.ts`
  - ownership/link metadata, inbound edge maps, path/attribute helpers

### Visual data map (graph view)

- `src/datamap/datamapGraph.ts` — pure (no `vscode`) `buildDatamapGraph(ProjectContext)` → `{ nodes, edges }`. Only `SOAR_ID` vertices become nodes; **every outgoing datamap attribute becomes a `GraphRow`** of its node (identifier-valued rows own a graph edge, leaf rows carry `valueLabel`). Row `id` = `<vertexId>::<attr>::<targetId>` — stable across reloads and equal to the row's edge id; this is the key future overlays (rule usage, live working memory, edits) should attach to. BFS from the datamap root; first inbound edge is a `child` edge, later ones (shared/linked/`^superstate`) are `link`. Node `kind`: `state` (root), `operator`, `high-level-operator`, `substate`, `other` (and `lti`, a long-term identifier of semantic memory, only in the gold trace viewer). Edge `kind`s `child`, `link`, `substate`, and `instance` (an identifier of working memory → the long-term identifier it is an instance of; gold trace viewer only, drawn dashed teal). An operator vertex is high-level when its `^name` matches a layout `HIGH_LEVEL_OPERATOR`/`HIGH_LEVEL_FILE_OPERATOR` node name (same matching as the tree provider's `buildHighLevelSubstateMap`); it then gets a synthetic `substate` row/edge to the layout node's `dmId` root (a disconnected subgraph). Dangling edges become a flagged row without an edge. Covered by `test/lsp/datamap/helpers/datamap-graph.test.ts`.
- `src/datamap/datamapGraphUsage.ts` — pure `buildGraphUsage(project, datamapIndex, documents)` → `{ status: Record<rowId, RowUsageStatus>, byName: Record<attrName, {tested, created}> }`. Status (`ok` / `tested-not-created` / `created-not-tested` / `unused` / `architectural`) comes from `DatamapUsageAnalyzer.analyzeDatamapUsage` buckets (row id == the analyzer's `parent::name::target` key), `byName` from `DatamapUsageAnalyzer.collectAttributeReferences` (one `AttributeReference {uri, production, line}` per production and side). Matching is by attribute name, like the rest of the usage analysis. Covered by `test/lsp/datamap/helpers/datamap-graph-usage.test.ts`.
- `src/datamap/datamapGraphPanel.ts` — `DatamapGraphPanel` (imports `vscode`): singleton editor-area `WebviewPanel` (nonce CSP, `localResourceRoots: dist/`), constructed with a `DatamapGraphHost` (`getContext`, `onEdited`) supplied by `src/extension.ts`. Host owns data; webview is render-only and posts intents. Host→webview: `{type:'graph', graph}`, `{type:'usage', usage}`. Webview→host: `ready`, `addAttribute`, `addLinkedAttribute`, `editAttribute`, `deleteAttribute` (all routed to the existing `DatamapOperationsUi.*` flows — no parallel edit logic; after success `host.onEdited()` refreshes the tree, which refreshes the graph; no undo snapshot is taken), `openReference` (opens the `.soar` file at the production's line). `.soar` parses are cached per file by mtime. `refreshIfOpen()` runs on `datamapProvider.onDidChangeTreeData` (so a `.vsa.json` change picked up by the `ProjectManager` file watcher refreshes the open graph); `refreshUsageIfOpen()` runs on `.soar` save.
- `src/webview/datamapGraphWebview.tsx` + `.css` — the visual data map's and working memory view's page: only its `App` (messages from the host); the canvas is `GraphCanvas` in `src/webview/graphCanvas.tsx`, which the gold trace viewer shares, and the one `acquireVsCodeApi()` call is in `src/webview/vscodeApi.ts` (`post`). `GraphCanvas` takes optional overlay props besides `graph`/`usage`/`settings`: `marks` (`GraphMarks` of `src/webview/graphMarks.ts`, pure: `key` / `support` / `anchor` per row or node, with an optional `fact` (hovering a row outlines every row of its fact) and `ref`; drawn as row classes `mark-*`, edge colours and legend entries), `traceOnly` (`traceGraph`: only marked rows, their nodes and targets), `rowActions` + `onRowAction` (extra row buttons), `focus` (`{nodeId, rowId, seq}`: select, expand collapsed ancestors and frame; a new `seq` asks again) and `onSelectionChange`. The canvas: React + `@xyflow/react` renderer, `@dagrejs/dagre` LR layout (owning edges only shape ranking). Custom node = header + one interactive `.attr-row` per attribute with its own source `Handle`, so edges anchor at the attribute, plus a `+ attribute` / `+ link` row. Per-row hover actions: ✎ edit (not on link/synthetic rows), ✕ delete (link/dangling rows only remove the edge via `removeLinkedAttribute`). Click a row — or its edge, since an edge id equals its source row id — to select it (edge glows, detail panel lists testing/creating rules; clicking a rule opens it and highlights it); chevron on an id-valued row collapses that child subtree (the viewport is not moved by collapse/expand; it only auto-fits on the first layout of a project, and for search focus). Datamap edge `comment`s are shown as the hover hint on attribute rows and on vertex headers (the owning edge's comment) and in the detail panel (`GraphRow.comment` / `GraphNode.comment`). Vertices with `GraphNode.targets` show a small file icon in their top-right corner (the only access point — no right-click/double-click menu); clicking it opens a menu of those targets (file / folder associated through the layout tree: operator → its `.soar` file, high-level operator / substate → file + folder to reveal, root state → project folder; plain structures such as `^io` have none). Targets come from `buildLayoutPathIndex` (`src/layout/layoutPaths.ts`, pure) and an operator is resolved within its own state's layout container first, so the same operator name in two substates opens the right file. The webview sends only `{nodeId, index}` (`openTarget`); the host resolves the path from its own graph. Edge styles: solid = owning `child`, dashed = `link` (shared/back-reference), dotted purple = HLO → `substate`.
  - No top toolbar. Settings `soar-dev-tools.graph.showRuleUsage` (default on; rule-usage overlay) and `soar-dev-tools.graph.tidyEdges` (default on) are VS Code settings only, pushed to the webview as `{type:'settings'}` (`src/datamap/graphViewSettings.ts`, sent by both `DatamapGraphPanel` and `WorkingMemoryPanel`, plus on config change). There are no Fit / Re-layout buttons (the viewport still auto-fits on first layout). A search icon button (`ControlButton`) sits in the zoom controls; the legend is an expandable panel bottom-left (next to the zoom controls); the WM `+N −M` counter floats top-right.
  - Rule-usage overlay (setting `showRuleUsage`): red/amber left stripe for tested-not-created / created-not-tested, dimmed italic for unused, `T<n> C<n>` badges. Rule highlight is always available and independent of the setting: pick a Rule result in the search (or click a rule in the detail panel) to mark the rows that production tests (blue) / creates (green); clicking the empty canvas clears it.
  - Edge-crossing reduction (setting `tidyEdges`): dagre lays out whole vertices and ignores link edges and the attribute row an edge leaves from, so children weren't ordered by their parent's row order. `src/webview/rowOrdering.ts` (pure, `orderRanksByRows`) keeps dagre's ranks and re-orders each rank left to right by the barycenter of its incoming edges' source-row positions (link edges included). Covered by `test/webview/row-ordering.test.ts`.
  - Nodes are draggable (dragged positions override the dagre layout until the visible node set changes); keep them draggable — React Flow sets `pointer-events: none` on nodes that are neither draggable nor selectable, which makes rows unclickable.
  - Spotlight-style search palette (⌘/Ctrl+F or the search icon in the zoom controls; centered overlay) with filter chips directly below the input (Operators / States / Structures / Attributes / Values / Rules; multi-toggle, none = all): results typed by kind — High-level operator / Operator / State / Substate / Structure (vertex titles), Attribute (`^name`, with a value-type badge), Value (enumeration choice or range text; `GraphRow.choices` carries the full enum list), Rule (production names from the usage data). Matching uses `fuse.js`: exact substring hits first (prefix before infix), then similar matches (tagged "≈ similar"; queries under 3 chars match literally only). ↑/↓ move, Enter or click picks, Esc closes. While open, matches are highlighted on the canvas and non-matching vertices dimmed; picking selects the row, expands collapsed ancestors and zooms to it (a Rule result enables the usage overlay, highlights that rule and frames the vertices it touches).
  - Colors follow the live VS Code theme (`colorMode` driven by the body `vscode-light`/`vscode-dark` class via a MutationObserver; React Flow `--xy-*` vars are mapped to VS Code vars in the CSS). High-level operators: orange, thicker border; operators blue; state green; substate purple.
  - The live-kernel working-memory overlay is not implemented yet.

### Gold trace viewer

For the gold traces of explainable-soar-agents (`data/testset/items.json`, checked against the committed snapshots in `data/snapshots/` by its `scripts/gold.py`): view an item's trace on the snapshot's working memory, any episode of episodic memory and semantic memory, and change it. The extension does not run Soar itself; it starts that repository's helper `scripts/gold_viewer.py`, which loads each agent's snapshot into a Soar process (gold.py's `Snapshot`, never run) and makes every change through gold.py, so the file stays as `gold.py --update` writes it and each trace is closed anew.

- `src/goldTrace/goldHelper.ts` — `GoldHelper` (no `vscode`): spawns the helper (`spawnCommand`, a shell command line in a folder; tests inject a fake), sends JSON lines `{id, method, params}` and pairs the answers `{id, result}` / `{id, error}` by id; started on first use and again after it exited; rejects what is pending on exit or `dispose()`. Covered by `test/goldTrace/gold-helper.test.ts`.
- `src/goldTrace/goldMarks.ts` — pure: the helper's payload types (`GoldItemView`, `GoldElementView` with its `target`: the view and row where an element shows, `GoldMemory`, `GoldTimeline` with `ticks` and `spans`), `showsIn`, `marksFor(gold, view, smem)` (row marks; `ref` = the element's identity, none on anchors), `elementForRow` (the `wme` / `episode-wme` / `smem-wme` a row stands for), `buildGoldGraph` (WM or episode, plus SMem nodes `smem:@N` of kind `lti` with `instance` edges), `landingOf` (where an opened item shows first: its strongest element in view, else its strongest episode), `spanLanes` and `nodeOfRow`. Covered by `test/goldTrace/gold-marks.test.ts`.
- `src/goldTrace/goldTracePanel.ts` — `GoldTracePanel` (imports `vscode`): singleton editor `WebviewPanel` "Gold Trace Viewer" (`retainContextWhenHidden`), command `soar.showGoldTraceViewer`. Runs the helper with setting `soar-dev-tools.goldViewer.command` (default `uv run python scripts/gold_viewer.py`) in the first workspace folder, which must be the explainable-soar-agents repository; the helper's stderr goes to the output channel "Soar Gold Trace Viewer". Requests are queued one at a time; memory is cached per agent and view. Host → webview: `settings`, `init`, `item`, `timeline`, `graph` (graph + marks + view + focus), `marks`, `cycle` (the decision log of the cycle on screen), `prefill`, `prefs`, `rules`, `datamap`, `status`. Webview → host: `ready`, `selectItem`, `selectView`, `setSmem`, `rowSelected` (fills the add form; a WM row also lists its slot's preferences), `rowAction`, `elementAction`, `focusElement`, `group`, `ungroup`, `addElement`, `addToFact` (the helper's `add_to_fact`: an element, new or of the trace, becomes one more form of a fact, a key element if the fact's forms are), `replaceElement`, `searchRules`, `searchDatamap`, `openRule` (opens the snapshot's `rules.soar` at the rule), `refresh`. Edits are refused unless the helper reads the snapshots the items are anchored to.
- `src/webview/goldTraceWebview.tsx` + `.css` — left: item picker (agent filter, search), the item (question EN/DE, reference answer, rationale, `gold.py` problems), its gold trace grouped by fact (★ key / • support / ⚓ anchors folded away; key on/off, edit = replace, delete, check several to group or ungroup a fact, and a "→ fact" menu on each element, anchors too, that moves it into another fact), the decision log of the cycle on screen, and an add panel (element form from gold.py's selectors, with a "form of the fact" choice; rules with bodies (selected text → excerpt), datamap lines, a slot's preferences), each with ★ / + to add and the "→ fact" menu (`FactPicker`, the item's facts from `FactsContext`), which adds it as one more form of a fact. A row of the graph fills the form, so a graph element joins a fact through the form. Middle: `GraphCanvas` with the marks, "trace only", "semantic memory" (only for agents that have it), row buttons (★ / + add, ☆ / ★ key, ✕ remove; on an anchor ★ / + annotate it). Right: the episode bar after Time Machine — now at the bottom, older episodes above, one tick per episode (gold: a key element annotated there, blue: support or anchor, indigo: a decision-log element of that cycle, faint: other items of the agent, named on hover); the stretch an episode WME holds in is a band left of the ticks; hover magnifies like a dock; ▲/▼, the wheel, ↑/↓, PageUp/PageDown, Home/End and "Now" move; a new episode recedes in (not under `prefers-reduced-motion`).

### Datamap validation

- `src/datamap/datamapValidator.ts`
  - validates Soar attributes against datamap
  - variable binding/path checks
  - context-aware operator augmentation check: a `(<var> ^name <const>)` test narrows that variable's bindings to the datamap vertices whose `^name` enumeration includes `<const>` (`applyNameConstraints`); an augmentation on such a name-constrained variable is then flagged when the attribute is absent on every bound vertex even if it exists elsewhere in the datamap (`validateAttributeInContext` + `attributeExistsFromVertices`). Gated to name-constrained, non-`<s>` variables to avoid false positives from imprecise/`^superstate`/root bindings. Covered by `test/lsp/datamap/helpers/operator-context.test.ts`.
  - operator propose/apply consistency check (`validateOperatorProposeApplyConsistency`): an operator attribute _tested_ on the apply side (LHS) but _created_ (RHS) by no rule **anywhere in the project** is flagged ("this rule can never match"). This is project-wide, so it requires `projectContext.operatorAugmentationIndex` — a `Map<operatorName, Set<first-path-segment>>` built by the static `DatamapValidator.buildOperatorAugmentationIndex(documents)` over all project files; the check is skipped when the index is absent (avoids cross-file false positives). It relies on the parser's per-attribute `side: 'lhs' | 'rhs'` field, exempts `^name`/`^operator` and negated tests, compares by first path segment, and dedupes value-expanded entries. The index is built in the MCP project validator (`soarMcpCore.validateProjectAgainstDatamap`), the datamap/legacy test harnesses, and lazily (cached, cleared on save) in `src/extension.ts` (`ensureOperatorAugmentationIndex`). Covered by `test/lsp/datamap/fixtures/vars/vars/missing-attribute-test-in-propose.soar`.
    - `resolveOperatorContext` resolves an operator variable's possible name(s) (`varToNames: Map<var, Set<name>>`) from a literal `(<op> ^name literal)` test, and additionally — for `(<op> ^name <var>)` with a non-literal value — from a disjunction of literals the same production tests `<var>` against elsewhere on the LHS (e.g. `^operation { << add subtract >> <var> }` then `^name <var>`: a common "propose a family of operators from one rule" idiom), attributing the RHS creation to every disjunct.
    - It also tracks `ancestorOperatorVars`: operator variables reached via an ancestor state rather than the production's own `^operator` (either a direct dotted path like `^superstate.operator`, or the same thing decomposed across two conditions, `(<s> ^superstate <ss>) (<ss> ^operator <so>)` — detected as "bound via `^operator` but the parent isn't the state variable"). Such a variable could be populated by whichever rule anywhere in the project (or in a separately-sourced library) proposed the impasse that led here, so both the index builder and the consistency check treat it leniently: creations through it go into a wildcard bucket (index key `''`) that satisfies every operator, and apply-side tests through it are skipped outright rather than flagged.
  - enum value validation
  - infers state context from explicit `^name` tests and, when needed, from layout file location (high-level operator substate ancestry)
  - the state variable is not hardcoded to `<s>`: `SoarParser` records whichever variable is actually bound by the LHS `(state <var> ...)` condition in `SoarProduction.stateVariable` (set in `soarParser.ts`'s `collectFromCst`/`isStateCondition`), and the validator (`resolveInitialStateBindings`, unbound-variable check, `getExplicitStateNames`, `validateAttributeInContext`) and `completionProvider.ts`'s `buildVariableBindings` all key off `production.stateVariable ?? 's'` instead of the literal `'s'`. Covered by `test/lsp/datamap/helpers/state-variable-naming.test.ts`.
  - VS Code diagnostics creation moved to `src/datamap/datamapDiagnostics.ts` (`createDiagnostics(errors)`), so `datamapValidator.ts` itself has no `vscode` import and is safe in the MCP process

### Datamap structural integrity

- `src/datamap/datamapMetadata.ts`
  - ownership/link metadata, inbound edge maps, path/attribute helpers
  - `DatamapMetadataCache.checkLinkedAttributeIntegrity(project, datamapIndex)` — static method; returns `DatamapIntegrityIssue[]` with two kinds:
    - `dangling`: edge whose `toId` is not present in the datamap index at all
    - `unreachable-root`: linked attribute (shared-target edge) whose target vertex cannot be reached from the datamap root via the ownership DFS
  - `DatamapIntegrityIssue` carries `kind`, `parentVertexId`, `attributeName`, `targetVertexId`, and a human-readable `message`
  - called automatically by `validateProjectAgainstDatamap` (result appears in `ValidationSummary.datamapIssues`) and exposed standalone via the MCP tool `datamap_check_integrity`
  - `DatamapMetadataCache.getCanonicalName(vertexId)` — a vertex has no name field of its own in the schema (only inbound edges have names), so a shared/linked vertex's display name is ambiguous whenever more than one attribute points at it. This resolves it deterministically via the vertex's BFS-from-root owner (`getOwner`/`buildOwnershipMap`), not whichever inbound edge is encountered first by array order. Used by `DatamapOperations.addLinkedAttribute`'s target picker and `getParentDisplayName` (re-parent picker) instead of ad-hoc inbound-edge scans. Covered by `test/lsp/datamap/helpers/canonical-name.test.ts`.

### Datamap usage / stale-item detection

- `src/datamap/datamapUsage.ts`

  - `DatamapUsageAnalyzer.analyzeDatamapUsage(project, datamapIndex, documents, options?)` — static; cross-references every datamap attribute edge against all productions and classifies it by whether its name is _tested_ (appears on a condition / LHS) and/or _created_ (appears on an action / RHS). Returns a `DatamapUsageReport` with one `StaleDatamapItem[]` bucket per `DatamapUsageKind`: `neverTestedOrCreated`, `testedNotCreated` (conditions can never match), `createdNotTested` (dead WME), `neverTested`, `neverCreated`. Mirrors VisualSoar's five datamap "search" sweeps.
  - Name-based heuristic (an edge is tested/created if its attribute name appears anywhere as an attribute path segment on the matching side), matching `DatamapValidator`'s conservative "flag only if absent everywhere" philosophy — so a rename/delete that was never cleaned up is caught without false-flagging attributes reached through a different datamap path.
  - `StaleDatamapItem` carries `parentVertexId`, `attributeName`, `targetVertexId`, a best-effort dotted `path` from the datamap root (BFS), the `kind`, and a human-readable `message`.
  - `ARCHITECTURAL_ATTRIBUTES` (exported set: `superstate`, `top-state`, `type`, `impasse`, `choices`, `item`, `item-count`, `non-numeric`, `quiescence`, `attribute`, `io`, `input-link`, `output-link`, `reward-link`, `epmem`, `smem`, `operator`, `name`) is exempt from every bucket; callers can add more via `options.extraExemptAttributes`. Additionally the `^io.input-link` subtree is exempt from `neverCreated` and the `^io.output-link` subtree from `neverTested` (the environment, not rules, creates the input-link and consumes the output-link) — other buckets unaffected.
  - `collectAttributeReferences(documents)` — same segment/side rules as `collectAttributeUsage`, but records the productions (`AttributeReference`) behind each name; used by the visual data map overlay.
  - Thin wrappers: `findStaleDatamapItems` (→ `neverTestedOrCreated`), `findTestedNotCreatedDatamapItems` (→ `testedNotCreated`). Helpers `collectAttributeUsage(documents)` (`{ tested, created }` sets; an attribute with no `side` counts on both), `collectReferencedAttributeNames`, `hasDynamicAttributeTests` are exposed for reuse; a project using `^<var>` dynamic attribute tests can produce false positives.
  - called by `SoarMcpCore.validateProjectAgainstDatamap` (`ValidationSummary.staleDatamapItems` + `.testedNotCreatedDatamapItems`) and by `src/extension.ts` `checkProject` via `runStaleDatamapCheck` (gated by the `soar-dev-tools.datamap.checkStaleItems` setting, default `true`; the "Show Details" report lists stale + tested-but-never-created items inline as warnings). The other three buckets are analyzer-only. Covered by `test/lsp/datamap/helpers/datamap-stale-items.test.ts`.

- Deletion clean-up (`src/datamap/datamapOperations.ts`):
  - `DatamapOperations.removeVertexRecursive` (public static): two-pass strategy — collect full subtree IDs, then sweep every SOAR_ID vertex and strip any outgoing edge pointing into the deleted set, preventing dangling link edges after an owned-vertex deletion
  - `DatamapOperations.deleteAttributeCore(context, parentVertexId, attributeName, removeLinkOnly?)` (public static): pure deletion logic with no VS Code UI calls. Removes the named edge from the parent, determines ownership via `ownerParentId` from edge metadata, calls `removeVertexRecursive` when appropriate, saves the project, and returns `{ parentVertexId, attributeName, targetVertexId, removedAsLinkOnly }`. Used directly by tests and delegated to by both the UI path and MCP layer.
  - `DatamapOperationsUi.deleteAttribute` (public static, in `datamapOperationsUi.ts`): UI path — shows a confirmation dialog (`showWarningMessage`) then delegates to `DatamapOperations.deleteAttributeCore`
  - `SoarMcpCore.deleteAttribute`: thin wrapper — loads context, delegates to `DatamapOperations.deleteAttributeCore`

### Layout / project structure editing

- `src/layout/layoutTreeProvider.ts`
  - `LayoutDragAndDropController` (exported) — drag-and-drop on the `soarLayout` view (mime `application/vnd.code.tree.soarlayout`). Delegates to `LayoutOperations.moveNode`; reloads layout + datamap views after a successful move. Registered via `dragAndDropController` on the tree view in `src/extension.ts`.
- `src/layout/layoutOperations.ts`
  - uses shared `generateVertexId` when creating datamap vertices for layout-driven edits
  - `renameNode` (UI) prompts then delegates to `renameNodeCore(projectContext, nodeId, newName)` (pure, used by tests). Rename now: rejects sibling-name collisions, renames the backing `<name>.soar` file (and, for high-level operators, the substate `<name>/` folder + `<name>_source.soar`) on disk, updates source scripts, and keeps the datamap operator `^name` enumeration in sync (parent-state operator vertex + high-level substate root). Only renames artifacts that follow the standard `<name>.soar`/`<name>/` naming.
  - `moveNode(projectContext, nodeId, targetNodeId, { showMessages? })` — drag-and-drop "full move": re-parents the layout node, moves the backing file(s)/folder on disk (a folder move is a single directory rename of the whole subtree), updates source scripts, and moves the `^operator` datamap edge to the destination state (`moveOperatorEdgeInDatamap`, reusing the existing operator vertex). Dropping onto a plain `OPERATOR`/`IMPASSE_OPERATOR` converts it to high-level first; onto a leaf drops into the leaf's parent. Guards against moving onto self/descendant and destination name collisions. No undo (filesystem moves are not snapshot-reversible).
  - `checkOperatorDatamapSync(projectContext): OperatorSyncIssue[]` — verification step: every `OPERATOR`/`HIGH_LEVEL_OPERATOR` layout node must have a matching `^operator` entry (with a `^name` enumeration including the node name) in its parent state's datamap. Run as part of the combined `soar.checkProject` command (`src/extension.ts` `checkProject`), whose "Show Details" report lists any operator-sync issues inline.
  - add-operator/impasse/file/folder now reject a duplicate sibling name (case-insensitive) up front via `findChildByName`, returning `{ success: false, error }` and an explicit error notification instead of silently failing or producing inconsistent state.
- `src/layout/projectSync.ts`
  - shared project-file gathering helpers (including existing `.soar` collection) reused by project-wide datamap validation flows
  - `findOrphanedFiles()` loads `.soarignore` via `soarIgnore.ts` and skips matching files before returning
- `src/layout/soarIgnore.ts`
  - `loadSoarIgnore(projectRoot)` – reads `.soarignore` (next to `.vsa.json`) using gitignore semantics (`ignore` npm package); returns an `Ignore` instance (empty = nothing ignored if file absent)
  - `isIgnoredByPatterns(ig, relativePath)` – returns true if the path should be excluded
  - `DEFAULT_SOARIGNORE_CONTENT` – template written to new projects
- `src/layout/projectCreator.ts`
  - creates a default `.soarignore` file in the project root on project creation
- `src/layout/undoManager.ts`

### Soar parsing and language server

The Soar parser is **Chevrotain-based** (not regex). Three files:

- `src/server/soarLexer.ts` — Chevrotain tokens + `soarLexer`. Soar is whitespace-delimited; a `Symbol` starts with a letter/`_`/`*` and excludes the dotted-path `.` and structural chars, so operators (`+ - = < > << >> ! ~ @`), brackets, `^` and `.` only tokenize when not part of a constant run. Token order encodes precedence (e.g. `<<`/Variable before `<`). `Float` (`-?\d*\.\d+`, allowing a leading-zero-elided form like `.3`) is ordered **before** `Dot` so a bare `.3` value lexes as one Float token rather than `Dot`+`Integer` (which would otherwise misparse as a dotted-attribute-path continuation).
- `src/server/soarGrammar.ts` — `SoarGrammar extends CstParser` (recovery enabled). Grammar for one production: `(sp|gp) { name doc? flag* condition* --> action* }`, covering LHS conditions (id-tests, `-^` negation, dotted paths, `<< >>` disjunctions, `{ }` conjunctive/relational tests) and RHS actions (`makeAction`, function calls, preferences). `attributeSegment` also accepts `attributeConjunctiveSegment` — a conjunctive attribute test `^{ test* }` whose body is the full `valueTest*` (per the Soar manual, "all of the tests that can be used for values can also be used for attributes"): a literal/disjunction that constrains the attribute name, a relational/predicate test (`^{ <ta> <> name }` — any attribute except `name`), and/or a variable capturing which name matched. `eslint-disable naming-convention` because the DSL uses uppercase method names.
- `src/server/soarParser.ts` — `SoarParser.parse(uri, content, version)` (unchanged public API → `SoarDocument`). Tokenizes once, isolates each `(sp|gp){…}` block at the token level via `findMatchingCurly` (so top-level CLI commands like `source`/`pushd` are ignored, and braces inside `|…|`/`"…"` strings don't miscount), runs the grammar per block, and walks the CST to build `SoarProduction` (variables, attributes with parent-id context + dotted-path/disjunction/multi-value expansion, function calls). Strictness: lexer errors (scoped to production blocks only), grammar errors (multiple per production via recovery), and unmatched-brace are all emitted as `soar-parser` diagnostics. An unterminated trailing production (while typing) is still best-effort parsed so completion/hover work; its grammar errors are suppressed (only the unmatched-brace diagnostic shows).
  - `expandAttributePaths` reduces an attribute path to zero-or-more static name strings, expanding `<< a b >>` disjunctions and conjunctive segments (`conjunctiveAttributeLiterals` extracts positive-equality constraints from a `^{ … }` body — bare constants and inner disjunctions constrain the name; a relational test like `<> name` or a lone variable does not). When no static name can be derived — a fully-dynamic attribute (`(<id> ^<var> <value>)`), a relational-/variable-only conjunction (`^{ <ta> <> name }`), or a degenerate empty disjunction — it yields the wildcard `''` **rather than an empty result**, so the whole attribute test is never silently dropped by `collectAttribute`. The datamap validator treats `name === ''` as a wildcard: skips existence/enum checks and, for binding, unions the target vertices of all the parent's out-edges (`childTargetVertices`).
  - A bare-variable attribute name (`^<var>`) also records `SoarAttribute.attributeVariable` (`attributePathVariable` in `soarParser.ts`). In Soar a variable in attribute position is bound (it ranges over the parent's attributes and may be dereferenced as an identifier — the default-rules "duplicates table" idiom `(<d> ^<id> <v>) (<id> ^…)`). The validator's first pass binds that variable to the union of the parent's child targets so a later identifier dereference isn't falsely flagged unbound. Covered by `test/lsp/datamap/helpers/conjunctive-attribute.test.ts`.
  - `collectValues` tags each RHS/LHS value with `equality: boolean`; a literal reached through a non-equality relational operator (`<>`, `<`, `>`, `<=`, `>=`, `<=>`) is treated like a negated attribute (`isNegated`) for validation purposes, since it isn't an assertion that the value equals that literal. Values inside a `functionCall` (e.g. `(* .9 <ev>)`) are not collected at all — they're computed at runtime, not literal values of the attribute.
  - `SoarProduction.additionalStateVariables` records variables bound by a second (or further) `(state <var> ...)` idTest in the same production (e.g. a fresh impasse-state test); the validator binds these the same as the primary state variable so they aren't flagged as unbound.
- `src/server/soarLanguageServer.ts`
- `src/client/lspClient.ts`

`chevrotain` is a runtime dependency, bundled into all three esbuild outputs.

### Debug adapter (SML socket transport)

- `src/debug/smlSocketClient.ts`
  - strongly typed SML XML socket client
  - 4-byte big-endian length framing
  - call/response correlation via `ack`
  - auto-reply for inbound `doctype=call` messages
  - persistent socket behavior (no user-configurable idle timeout)
- `src/debug/soarSmlDebugAdapter.ts`
  - inline DAP adapter implementation (`vscode.DebugAdapter`)
  - DAP→SML mapping for initialize/launch/threads/stackTrace/scopes/variables/continue/next/stepIn/stepOut/pause/evaluate/disconnect
  - DAP thread model maps one thread per Soar agent discovered from `get_agent_list`
  - DAP call stack maps to goal-stack states per selected thread/agent and is recomputed on stop/stack requests; frames are returned current→root so VS Code auto-selects current state
  - stable identity maps preserve deterministic IDs across session lifetime: agent→threadId, state→frameId, objectKey→variablesReference
  - advertises DAP `supportsInvalidatedEvent` and emits `invalidated` (`all`) after each stop to force Watch/Variables/UI refresh
  - `scopes` returns `Working Memory`, `Operator`, and `IO Link` sections for each selected state frame
  - Variables section targets: `Working Memory` uses `print <state> -d <printDepth> -t`, `Operator` uses `print <o> -d <printDepth> -t`, and `IO Link` uses `print I1 -d <printDepth> -t`
  - Variables depth is user-configurable via debug configuration `printDepth`
  - `variables` resolves structured WMEs (identifier-expansion via stable references) from section/identifier contexts
  - always emits an initial `stopped` event on connect to select first stack frame automatically
  - stop transitions (`entry`/`step`/`pause`) emit `preserveFocusHint: false` so VS Code focuses the newest selected frame
  - no editable Variables entries; command interaction is handled via Watch/Debug Console evaluate requests
  - applies configurable `printDepth` (`-d`) and `printTree` (`-t`) formatting to Variables and Watch print rendering
  - watch evaluation is frame-context aware (`frameId`→state) and returns stable identifier references when possible
  - watch evaluation is fault-tolerant: retries once on transient post-step failures and returns `<unavailable: ...>` value (success response) instead of DAP error
  - restart + re-initialization: the adapter advertises `supportsRestartRequest`; the green restart arrow maps to `init-soar` (`handleRestart`) instead of VS Code's disconnect + relaunch. It also registers for the kernel event `after-agent-reinitialized`, so `init-soar` from any source (restart, debug console, other CLI) calls `onAgentReinitialized`: bumps `epoch`, resets the current phase to `input`, drops cached goal stacks and emits a `stopped` (`entry`) event (or just view refresh events if running). Snapshots carry `epoch`; `WorkingMemoryPanel` resets its change baseline and revealed ids when it changes. Tests in `test/debug/continue-pause.test.ts`.
  - continue/pause: `continue` starts the blocking `cmdline run` in the background (`runUntilStopped`, no reply timeout via `timeoutMs: 0`) and answers immediately with a `continued` event, so VS Code swaps Continue for Pause; Pause sends `cmdline stop` over the same socket (the kernel handles it while `run` blocks), then `runUntilStopped` sees `run` return, refreshes state and emits the single `stopped` event (also when the run ends on its own). Covered by `test/debug/continue-pause.test.ts` (fake blocking kernel).
  - runs started by someone else (another CLI, the Java debugger, an MCP client): the adapter registers for the agent event `after-run-ends` (fires for every run incl. `step`/`run -d 1`, verified on a real kernel; `system-stop` is client-fired and not used, unlike the Java debugger's `AbstractUpdateView`, which also uses `after-decision-cycle` for periodic updates). `onRunEnded` ignores it while an own run is in flight (`ownRunDepth`, set in `runCmdline` for `run …` lines not typed in the Debug Console) and otherwise debounces (100 ms) into `onExternalRunEnded`: refresh execution context + `stopped` (`step`) + `soarWorkingMemoryChanged`, so tree/variables/WM graph update. `run` typed in the Debug Console counts as external. Tests in `test/debug/continue-pause.test.ts`.
  - `evaluate` forwards Debug Console (`repl` context) input directly as Soar CLI command text and resolves non-REPL expressions in frame context
  - supports custom request `soarSetVariablesDepth` to update Variables depth at runtime and emit `invalidated` for variables
  - debug configuration provider + descriptor factory for debug type `soar-sml`
- `src/debug/soarProcessLauncher.ts` + `SoarSmlDebugConfigurationProvider` (in `soarSmlDebugAdapter.ts`)
  - spawn mode: a `soar-sml` launch config with `sourceFile` (absolute path, mandatory) starts the local Soar install, then attaches. Managed args: `-l` (`listen`, default true), `-n`, `-p <port>` (default 12121), `-s <sourceFile>`; extra args via `soarArgs`. Config `soarExecutable` overrides the setting.
  - executable from settings `soar-dev-tools.executablePath.macos|linux|windows` (picked by `process.platform`, `platformSettingSuffix`; scope `machine-overridable`: user/machine setting, overridable per workspace; launch config `soarExecutable` wins over both)
  - agent output in the Debug Console (`src/debug/agentLog.ts`, `AgentLog`, pure): spawn mode shows everything as a Soar CLI-style transcript in the debug session's Debug Console via DAP `output` events. The launch provider writes startup output before any session exists, so `AgentLog` buffers it (keyed by `soarProcessId` in `agentLogs`) until the adapter attaches a sink at launch; info lines use category `console`, stderr `stderr`. Two sources, because the CLI's stdout is a pipe and libc buffers it (`PrintCallbackHandler` in `Soar/SoarCLI/soar_cli.cpp` never flushes, so traces would arrive late/never): (1) stdout/stderr only **during startup** — `launchSoarProcess` waits until the CLI flushes its `<agent> % ` prompt (end of `-s` sourcing; `handle.startupOutput`, 60 s soft timeout) and `reportSourcing` warns if there is no `Total: N productions sourced` line, 0 productions, or error-looking lines; later stdout is dropped, stderr always shown; (2) after attach the adapter registers for the kernel `print` event (`parsePrintEvent`, only when an agent log exists) and writes each event's `message` (the watch trace: operator selections, firings) to the log, plus an echo of `run`/`init-soar`/`stop` and Debug Console commands with their result (`runCmdline` echo, `ECHOED_COMMAND`). `reportLoadedRules` additionally runs `print --all --name` and writes the production count (or a 0-rules warning). Assumption: `print --all --name` lists one production name per line, and the `print` event carries its text in `<arg param="message">` (from `sml_ClientAgent.cpp`); neither verified against a live kernel. Tests: `test/debug/soar-process-launcher.test.ts` (fake CLI, `parsePrintEvent`). Real-kernel smoke test: `test/debug/soar-smoke.test.ts` (water-jug-simple: loader sourcing → 15 productions, `print --all --name`, `print` events from `run -d 3`, and `_firstload.soar` alone → 0). Executable from `SOAR_EXECUTABLE` (authoritative if set), else `../Soar/install/bin/soar`, else PATH; skipped when none is found unless `SOAR_SMOKE_REQUIRED=1`, which makes a missing kernel/submodule a failure (for CI). New unit test files must also be imported in `test/helpers/index.ts` (`npm test` runs only that file).
  - process handle tracked by `soarProcessId` in the resolved config; killed on `onDidTerminateDebugSession` / provider dispose
  - command `soar.startAgentAndDebug` ("Start Agent and Debug"): sources the selected project's loader script `<project>.soar` next to the `.vsa.json` (`findLoaderScript` in `src/layout/layoutPaths.ts`; it does `pushd <folder>` / `source <project>_source.soar` / `popd`, and `projectCreator.ts` writes it). `_firstload.soar` is only the first file that script sources (settings like `learn --off`), so sourcing it alone loads 0 productions; `findEntryScript` (layout-tree lookup of `_firstload.soar`) is only a fallback when no loader exists; with no project selected it runs `showProjectSelector` (auto-selects a sole project); file picker only as last resort. Tests: `test/debug/soar-process-launcher.test.ts`
- Live working-memory graph (command `soar.showWorkingMemoryGraph`, "Show Working Memory Graph")
  - adapter custom request `soarWorkingMemory` → `WorkingMemorySnapshot {agent, states, wmes}`: per goal-stack state, `print --internal -d 100 <S>` with SML `output="structured"`; `<wme tag attr id value valtype>` elements parsed from `rawXml` by `parseWmesFromXml` (`workingMemory.ts`, pure), merged by timetag. Adapter also emits custom DAP event `soarWorkingMemoryChanged` after every stop.
  - `buildWorkingMemoryGraph` (`workingMemoryGraph.ts`, pure) reuses the datamap `DatamapGraph` model (`readOnly: true`): one node per identifier, one row per WME, row id `<id>::<attr>::<value>`; kinds: top state → `state`, other goal-stack states → `substate`, targets of `^operator` → `operator`; BFS first inbound edge = `child`, later = `link`. Same colors as the datamap view. Options for other memories (used by the gold trace viewer): `kinds` (override a node's kind), `extraSeeds` (further roots, e.g. long-term identifiers), `links` (`{id: lti}` → a synthetic `instance of` row and `instance` edge, `instanceRowId`, drawn only when the target is in the graph) and `titleOf`.
  - `WorkingMemoryPanel` (`workingMemoryPanel.ts`) reuses the `datamapGraphWebview` bundle; refreshes on the custom event / session start/stop. The webview hides edit controls when `graph.readOnly`, and shows `emptyMessage` when `graph` is null.
  - Depth + reveal: the goal-stack graph prints each state with `-d <workingMemoryDepth>` (launch config, default 10). Identifiers whose contents were cut off get `GraphNode.canReveal`; the webview's ⤵ button posts `revealNode`, the panel adds the id to a per-session `revealed` set and passes it as `reveal: {ids, depth}` (setting `soar-dev-tools.workingMemory.revealDepth`, default 3) to the next `soarWorkingMemory` request. Cleared when the debug session changes.
  - Print views: launch config `workingMemoryViews` (string[] of `print …` commands; also setting `soar-dev-tools.workingMemory.defaultViews`, used by `soar.startAgentAndDebug`) and command `soar.addWorkingMemoryView` each open a `WorkingMemoryPanel` (one editor tab per command, keyed by command text). Request arg `lines` → adapter runs `normalizePrintLine` (print-only, adds `--internal`, rejects `;`/newlines) and sets `rootIds` (`findRootIds`: tops of the printed forest) so the graph starts there; a failing print (e.g. `<o>` with no operator) yields an empty view, not an error.
  - Folding (setting `soar-dev-tools.workingMemory.foldEmptyIdentifiers`, default on): identifiers with no known contents (empty ones like `R1`, or cut off by the depth limit) are not drawn as nodes; they become the value of their parent's row (`GraphRow.revealId`), with a ⤵ button on the row that posts `revealNode`. After a reveal that still yields nothing the row reads `<id> (empty)`. With the setting off, such identifiers are separate nodes with `GraphNode.canReveal`.
  - Change marks (setting `soar-dev-tools.workingMemory.showChanges`, default on): each panel keeps the WMEs of the previous stop and diffs against it (`diffWmes`, by content `wmeRowId` = `<id>::<attr>::<value>[ +]`, not timetag). New → green, retracted → red (retracted WMEs are kept in the snapshot for that stop so the rows still render, struck through), acceptable-preference WMEs (`preference="+"` attribute in the SML `<wme>`, i.e. proposed operators; row id gets a ` +` suffix) → orange. The baseline only advances when the adapter's `stopSeq` changed, and resets when the session, depth or reveal set changes. Toolbar shows `+N −M` and a legend. `GraphRow.change/proposal`, `GraphEdge.change/proposal`, `GraphNode.change`, `DatamapGraph.changes`.
  - Tests: `test/debug/working-memory.test.ts`
- `src/debug/stopPhaseTreeProvider.ts`
  - sidebar tree data provider for stop-phase selection with phases `input`, `propose`, `decision`, `apply`, `output`
  - defaults selection to `apply` (Soar default stop-before phase)
  - parses status output from `soar stop-phase` (`Stop before <phase>`) for UI synchronization
  - two independent markers: the user's stop phase (`soar stop-phase`; `stop before` + red breakpoint icon, set by clicking, re-synced on every stop) and the agent's **current phase** (yellow stack-frame icon only, no text label, `StopPhaseTreeProvider.setCurrentPhase`), which the kernel drives. The adapter registers for `before-/after-{input,propose,decide,apply,output}-phase` SML events at connect (`subscribeToPhaseEvents`, `SmlSocketClient.onIncomingCall`; kernel-initiated `event` calls carry `eventid`) and `parsePhaseEvent` maps `before-X` → X, `after-X` → successor of X, i.e. the phase the agent is in / about to run. It emits custom DAP event `soarPhaseChanged {phase}` (coalesced to ~10/s, and after every stop); a freshly spawned agent starts at `input`. The current-phase row is also selected (`TreeView.reveal`, `highlightActivePhase`) so VS Code paints its background.
  - tracks selected phase in-view and executes `soar.setStopPhase` command from tree items

### MCP / LLM integration

- `src/mcp/soarMcpTools.ts`
  - MCP tool definitions and schemas
- `src/mcp/soarMcpServer.ts`
  - MCP stdio server and request handlers
  - project-scoped tool calls are serialized per `projectFile` to prevent concurrent load/modify/save races
- `src/mcp/soarMcpCore.ts`
  - reusable core operations invoked by MCP tools
  - `datamap_update_attribute_edge` supports enum value updates via optional `enumChoices` for enumeration targets (including impasse value sets)
  - generates VisualSoar-style hex string IDs for new datamap vertices and layout nodes
  - owns persistent SML runtime bridge state for MCP (`agent_runtime_connect` lifecycle, current agent tracking, `soarCycleExecuting`/paused state)
  - `agent_runtime_connect` probes kernel `version` and `get_agent_list` immediately after socket connect; initial agent-list probe depends on connected client state (not pre-existing session state)
  - `agent_runtime_connect` opens a new socket when the host or port changed **or the old socket closed** (`SmlSocketClient.isConnected()`), so a client can reconnect to a restarted kernel at the same address; `agent_runtime_get_status` reports `running: false` once the socket closed. Covered by `test/mcp/helpers/agent-connect.test.ts`
  - executes Soar runtime commands over socket via `SmlSocketClient`
- `src/mcp/toolExecutionQueue.ts`
  - keyed async execution queue used by MCP server for safe parallelism
- `src/mcp/mcpRegistration.ts`
  - workspace MCP registration: writes BOTH `.vscode/mcp.json` (VS Code native client, `servers` key) and project-root `.mcp.json` (Claude Code, `mcpServers` key)
  - user-triggered only, via the `soar.setupMcpServer` command ("Setup MCP Server") — not run automatically on extension activation
  - writes MCP server command as `node <extension>/dist/mcpServer.js`
  - `SOAR_MCP_WORKSPACE` is set to a portable placeholder, not an absolute path: `${workspaceFolder}` in `.vscode/mcp.json`, `${CLAUDE_PROJECT_DIR:-.}` in `.mcp.json`. The server (`resolveWorkspaceRoot` in `soarMcpCore.ts`) falls back `SOAR_MCP_WORKSPACE` → `CLAUDE_PROJECT_DIR` → `process.cwd()`.

For MCP details (tool names, payloads, logging, and active-project behavior), start in those four files.

Current MCP coverage includes datamap CRUD, datamap structural integrity checks, project-vs-datamap validation (also returns `staleDatamapItems` + `testedNotCreatedDatamapItems` — datamap-usage sweeps), active-project lookup, layout node lookup, layout additions (operator/impasse operator/file/folder), and remote runtime control for running kernels via SML socket:

- `layout_promote_operator_to_high_level_node` (`nodeId`) — promote a plain `OPERATOR` layout node to `HIGH_LEVEL_OPERATOR` (creates the operator folder + `elaborations.soar` + `<name>_source.soar`, a fresh substate datamap vertex, swaps the layout node; the operator's own `.soar` stays at parent level). Idempotent (`alreadyHighLevel: true`); errors for unknown or non-`OPERATOR` nodes (impasse operators are not supported via MCP). Needed because `layout_add_operator_node` rejects plain-operator parents. Core logic is the vscode-free `promoteOperatorToHighLevel` in `src/layout/operatorPromotion.ts`, shared with `LayoutOperations.convertOperatorToHighLevel` (the interactive path) via injected path/ID helpers; covered by `test/mcp/helpers/promote-operator.test.ts`.
- `layout_find_nodes` — find layout nodes by `nodeId` (exact) or `name` (case-insensitive substring match); optional `type` filter and `includeChildren` flag; returns `{ matches: LayoutNodeDetail[] }` where each entry has `id`, `type`, `name`, `parentNodeId`, `filePath` (resolved absolute), `folderPath` (resolved absolute for folder/container nodes), and `dmId` (datamap vertex ID when present). Primary use: discover `parentNodeId` values before calling add-\* tools, or resolve file paths for nodes by name.
- `agent_runtime_connect` / `agent_runtime_disconnect`
- `agent_runtime_get_status` — returns `{ running: bool, soarCycleExecuting: bool, host, port, currentAgent }`; `running` is true when the connection is alive; `soarCycleExecuting` is true only while decision cycles are executing
- `agent_runtime_list_agents`
- `agent_runtime_run_decision_cycles` / `agent_runtime_step_decision_cycles` / `agent_runtime_pause` — these return `soarCycleExecuting` (not `isRunning`) in their result
- `agent_runtime_exec_cli` — generic CLI escape hatch for advanced/large-context LLMs
- Individual Soar CLI command tools (for smaller/local LLMs that need explicit schemas):
  - `agent_runtime_cli_production` — `production <subcommand>` (break/excise/find/firing-counts/matches/memory-usage/optimize-attribute/watch)
  - `agent_runtime_cli_print` — `print [options] [target]` (working memory, production memory, stack, GDS). Tool description spells out concrete recipes (e.g. `target="(S1 ^operator)"`, `options="--depth 2 --tree"`) since local models were passing invalid targets like bare `0` or `^operator`. `structuredOutput` defaults to `true` (requests SML `output="structured"` and adds a `names` array — every identifier/timetag in the result — to the response alongside `output` text); pass `structuredOutput: false` for plain `output="raw"` text only. Plumbed through `DebugEvalInput.structuredOutput` → `SoarMcpCore.debugEval`/`runSmlCmdline` → `SmlSocketClient.call({ output: 'structured' })`. Covered by `test/mcp/helpers/print-structured-output.test.ts` (fake framed-XML TCP kernel).
  - `agent_runtime_cli_preferences` — `preferences [options] [identifier [attribute]]`
  - `agent_runtime_cli_epmem` — `epmem [subcommand]` (enable/disable/get/set/stats/timers/viz/print/backup)
  - `agent_runtime_cli_explain_track_operator` — `explain track-operator [<name>|--all]` (track one operator, track all, or list tracked operators)
  - `agent_runtime_cli_explain_untrack_operator` — `explain untrack-operator <name|all>` (exclude one operator from tracking, or disable all-mode)
  - `agent_runtime_cli_explain_operator` — `explain operator <name> [--json] [--last <n>] [--start <cycle>] [--stop <cycle>]` (decision-cycle explanation data for tracked operators). By default the kernel shows the last 50 recorded decisions that fit into 40,000 characters (a given `last` counts decisions only, 0 = all; `start`/`stop` limit the cycles), so the schema gives `last` no default and starts its output with a summary: all recorded decisions, the ones shown, earlier and later ones with how often the operator was selected (also in the 500 cycles before the window), and the exact command for the next page (JSON: `recorded`, `window`, `earlier`, `before_start`, `later` beside `decisions`). The command line comes from `buildExplainOperatorLine` (`soarMcpTools.ts`), which refuses window values that are not non-negative integers; covered by `test/mcp/helpers/explain-operator.test.ts`. Needs a Soar kernel with the window (fork branch `explain-question`); an older kernel rejects the flags.
- `ask_agent` (`question`) — read-only; runs `explain question --json <question>` in the connected kernel: the question is linked to the agent's datamap with an embedding model and answered with evidence from working memory, the decision log, rules, episodic and semantic memory, in the elements of the explainable-soar-agents gold traces. The question goes word for word, in any language (`buildAskAgentLine`, `cliWords` in `soarMcpTools.ts`: the CLI tokenizer's specials become spaces, leading dashes go). The result is the kernel's JSON unchanged, as the text block (compact, one line) and as `structuredContent` (`asAskAgentResult`, which refuses output that is not a JSON object). The kernel's defaults apply, with the model of its `SOAR_EMBEDDING_MODEL`; the call waits up to `ASK_AGENT_TIMEOUT_MS` (120 s, through `DebugEvalInput.timeoutMs`), because a kernel's first question loads the model. Its name, title and description are those of the former `soar-mcp` server of the Soar fork, which it replaced (explainable-soar-agents decision 29). Needs a Soar kernel of the fork branch `explain-question` built with ONNX Runtime; covered by `test/mcp/helpers/ask-agent.test.ts`.

## User commands and settings (key extension contract)

See `package.json` (contributes/commands/configuration) and `src/extension.ts` (runtime command wiring).

- Legacy smoke-test command `soar.helloWorld` has been removed from both `package.json` contributions and `src/extension.ts` registrations.
- `soar.checkProject` (title "Check Project") is the single project-wide check. In one pass it runs, over the active project: datamap validation across all `.soar` files (`runDatamapValidation`), LSP diagnostics across all `.soar` files (`runLspValidation`), `DatamapMetadataCache.checkLinkedAttributeIntegrity` (dangling / unreachable-root edges), `LayoutOperations.checkOperatorDatamapSync` (operator ↔ datamap `^operator`/`^name` sync), and `DatamapUsageAnalyzer.analyzeDatamapUsage` (datamap attributes never tested-or-created, and tested-but-never-created — via `runStaleDatamapCheck`, gated by `soar-dev-tools.datamap.checkStaleItems`, default on). Datamap/LSP issues land in the Problems panel; a single summary notification reports counts and a "Show Details" action opens a combined plaintext report (integrity + operator-sync + stale/tested-not-created datamap items listed inline as warnings). Exposed as an icon button in the Datamap view title bar. It replaces the former separate `soar.validateSelectedProjectAgainstDatamap`, `soar.validateSelectedProjectAgainstLsp`, `soar.checkDatamapIntegrity`, and `soar.checkOperatorDatamapSync` commands.
- `soar.showDatamapGraph` (title "Show Visual Data Map", category Soar) opens the visual data map webview for the active project; also an icon button in the Datamap view title bar.
- `soar.showGoldTraceViewer` (title "Show Gold Trace Viewer", category Soar) opens the gold trace viewer (see feature map); setting `soar-dev-tools.goldViewer.command` (string) is the helper's command line.
- `soar.validateAgainstDatamap` validates just the active editor's document against the datamap (single-file scope, distinct from `soar.checkProject`).
- Settings: `soar-dev-tools.datamap.expandHighLevelOperators` (bool, default `false`), `soar-dev-tools.datamap.checkStaleItems` (bool, default `true` — enables the stale/unused datamap-item check inside `soar.checkProject`), `soar-dev-tools.graph.showRuleUsage` / `soar-dev-tools.graph.tidyEdges` (bool, default `true` — graph view options), `soar-dev-tools.goldViewer.command` (string, default `uv run python scripts/gold_viewer.py`).

Debug contract additions:

- `package.json` contributes debugger type `soar-sml` with launch attributes: `host`, `port`, `agent`, `printDepth`, `printTree`, `stopOnEntry` (`stopOnEntry` retained for compatibility; adapter auto-stops on connect)
- `src/extension.ts` registers debug configuration provider and debug adapter descriptor factory for `soar-sml`
- `package.json` contributes `soarStopPhase` sidebar view and commands `soar.setStopPhase` / `soar.refreshStopPhaseView` / `soar.setVariableViewDepth`
- `soarStopPhase` is contributed to VS Code's built-in Debug view container (not the custom Soar activity container)
- `src/extension.ts` wires stop-phase selection to active `soar-sml` sessions via DAP `evaluate` with `context: repl`, issuing `soar stop-phase <phase>` and queries `soar stop-phase` on debug-start/refresh to reflect current kernel state
- `src/extension.ts` exposes runtime Variables depth control (`soar.setVariableViewDepth`) via custom request `soarSetVariablesDepth` on the active `soar-sml` session

## Project file format

`.vsa.json` (VisualSoar schema version 6) is the canonical project file. It contains both the datamap graph (`vertices` with typed edges) and the layout tree (operators, files, folders). Compatible with VisualSoar 9.6.4.

## Data persistence locations

| What                    | Where                                                    |
| ----------------------- | -------------------------------------------------------- |
| Project file            | `.vsa.json` next to the agent's source files             |
| Active project (MCP)    | `.vscode/soar-active-project.json`                       |
| MCP server registration | `.vscode/mcp.json` (VS Code) + `.mcp.json` (Claude Code) |

Datamap and layout persist into the project file directly.

## Build, test, and quality checks

- Build: `npm run compile`
- Watch: `npm run watch`
- Lint: `npm run lint`
- Unit tests: `npm test`
- VS Code integration tests: `npm run test:ci`
- Markdown lint ignores `CHANGELOG.md` and `CLAUDE.md` via `.markdownlintignore`
- GitHub tag release workflow (`.github/workflows/ci.yml`, `release` job): packages VSIX, generates latest release notes via git-cliff (`cliff.toml`, `--latest`) into `release-notes.md`, and publishes with `softprops/action-gh-release` using `body_path`
  - changelog entries include a short linked commit SHA to the repository commit URL

## Test structure

Unit tests use mocha with `tsx` directly (`--import tsx`) — no VS Code needed. Test bootstrap is `test/helpers/index.ts` (populates the VS Code mock object at `test/helpers/vscode-mock.ts`). Since the extension imports `vscode` via ES `import` (not CJS `require`), the mock is wired in via a Node module customization hook — `test/helpers/vscode-mock-loader.mjs` intercepts the `vscode` specifier and re-exports properties off `globalThis.vscode`, registered by `test/helpers/register-vscode-mock.mjs` (preloaded via `--import` in `.mocharc.json`'s `node-option`).

| Test area                      | Location                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LSP/datamap validation         | `test/lsp/datamap/helpers/`                                                                                                                                                                                                                                                                                                                                                                        |
| Datamap integrity + deletion   | `test/lsp/datamap/helpers/datamap-integrity.test.ts` (uses `DatamapMetadataCache`, `DatamapOperations.deleteAttributeCore`, `ProjectLoader` directly — no MCP dependency)                                                                                                                                                                                                                          |
| Datamap usage / stale items    | `test/lsp/datamap/helpers/datamap-stale-items.test.ts` (`DatamapUsageAnalyzer.analyzeDatamapUsage` + wrappers + `SoarParser`, inline projects)                                                                                                                                                                                                                                                     |
| Datamap graph builder + usage  | `test/lsp/datamap/helpers/datamap-graph.test.ts`, `datamap-graph-usage.test.ts` (`buildDatamapGraph`: HLO vs operator classification, per-attribute rows, substate/link edges)                                                                                                                                                                                                                     |
| Graph marks, gold trace viewer | `test/webview/graph-marks.test.ts` (`mergeMarks`, `traceGraph`), `test/goldTrace/gold-marks.test.ts` (`showsIn`, `marksFor`, `elementForRow`, `buildGoldGraph`, `landingOf`, `spanLanes`, `buildWorkingMemoryGraph` options), `test/goldTrace/gold-helper.test.ts` (`GoldHelper` against a fake process)                                                                                           |
| Linked attributes              | `test/lsp/datamap/helpers/linked-attributes.test.ts`                                                                                                                                                                                                                                                                                                                                               |
| Parent reassignment            | `test/datamap-manipulation/fixtures/parent-reassignment.test.ts`                                                                                                                                                                                                                                                                                                                                   |
| Layout operations / undo       | `test/layout/`                                                                                                                                                                                                                                                                                                                                                                                     |
| MCP tools                      | `test/mcp/helpers/` (queue safety in `tool-execution-queue.test.ts`; ID format regression in `id-generation.test.ts`; enum update coverage in `update-attribute.test.ts`; structured `print` output in `print-structured-output.test.ts`; `explain operator` window in `explain-operator.test.ts`; `ask_agent` in `ask-agent.test.ts`; reconnect after a closed socket in `agent-connect.test.ts`) |
| Completions                    | `test/lsp/completions/helpers/`                                                                                                                                                                                                                                                                                                                                                                    |
| Legacy project compatibility   | `test/legacy-agents/`                                                                                                                                                                                                                                                                                                                                                                              |
| Integration (VS Code host)     | `test/integration/` — run via `npm run test:ci`                                                                                                                                                                                                                                                                                                                                                    |
| Manual debug launch setups     | `test/.vscode/launch.json` (Extension Host launch + `soar-sml` socket debug config for local end-to-end adapter checks)                                                                                                                                                                                                                                                                            |

`test/legacy-agents/helpers/project-validation.test.ts` auto-discovers every `.vsa.json` under the `test/legacy-agents/Agents` git submodule and validates each project's datamap against its own `.soar` files. For the project-wide operator propose/apply consistency check, it also resolves `pushd <dir>` / `source <file>` directives starting from each project's `_firstload.soar` (`resolveSourcedFiles`) so rules defined in a separately-sourced sibling library (e.g. a blocks-world variant sourcing `default/selection.soar`) are counted — those extra files feed the augmentation index only, not the project's own per-file error list.

## Agent usage guidance

When asked to modify behavior, first map the request to one of the sections above and open those files before changing code. Prefer reusing existing core logic (especially in datamap and project loader flows) rather than creating parallel implementations.
