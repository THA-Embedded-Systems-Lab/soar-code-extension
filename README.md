# Soar VS Code Extension

[![CI](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/actions/workflows/ci.yml/badge.svg)](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/actions/workflows/ci.yml)

A comprehensive VS Code extension for the Soar cognitive architecture, providing
syntax highlighting, intelligent code validation, datamap management, an
interactive visual data map, a debugger for running Soar agents, and seamless
VisualSoar project integration.

> **⚠️ Important**
>
> This does not include a Soar installation, for some functionality, e.g.
> launching a Soar kernel, the [Soar library](https://github.com/soargroup/soar/) must be
> installed.

## Features

### Project Creation

- **Command**: "Create New Soar Project"
- **Guided Setup**: Select directory and enter agent name
- **Default Datamap**: Standard Soar state structure with IO, memory systems
- **File Scaffolding**: Complete folder structure with source files
- **VisualSoar Compatible**: Generates .vsa.json project files
- **Ready to Run**: Includes initialization operator and elaborations

### Syntax Highlighting

- Complete TextMate grammar for Soar productions
- Color-coded keywords, variables, attributes, and operators
- Support for comments, strings, and numeric literals

### Language Server Protocol (LSP)

- **Real-time Validation**: Checks code against project datamap
- **Diagnostics**: Highlights errors at exact attribute locations
- **Code Intelligence**: Completions for attributes, values and operator names

### Datamap Management

- **Tree View**: Visual representation of working memory structure
- **CRUD Operations**: Add, edit, delete, and link attributes via UI
- **Type Support**: SOAR_ID, ENUMERATION, INTEGER, FLOAT, STRING
- **Cycle Detection**: Prevents infinite expansion of recursive structures
- **Multiple Views**: Switch between root and substate datamaps, or show
  high-level operator substates inline
- **Search**: One search field at the bottom of the Soar sidebar filters the
  datamap and project structure trees, including operator names

### Visual Data Map

- **Command**: "Show Visual Data Map" (also a button in the Datamap view title bar)
- **Graph View**: Each identifier is a box, each attribute a row; edges start at
  the attribute that points to them
- **Edit in Place**: Add, link, edit, and delete attributes from the graph
- **Rule Usage**: Marks attributes that are tested but never created, created but
  never tested, or unused, and lists the rules that test or create each attribute
- **Search**: Find operators, states, attributes, values, and rules, and zoom to them
- **Open Files**: Jump from an operator or substate to its `.soar` file or folder

### Project Structure

- **Layout Tree**: Hierarchical view of operators and files
- **VisualSoar Compatible**: Full bidirectional compatibility
- **Quick Navigation**: Click to open files
- **CRUD Operations**: Add operators, impasse operators, files, folders; rename
  and delete
- **Drag and Drop**: Move operators and files, including their files on disk
- **Orphan Detection**: Find and import untracked .soar files

### Code Validation

- Validates attributes against datamap structure
- Reports errors at actual attribute locations
- Escalated to errors (breaks Soar import if invalid)
- Auto-validates on save
- **Check Project**: One command runs all project-wide checks: datamap and LSP
  validation of every file, datamap integrity, operator/datamap sync, and
  datamap attributes no rule uses

### Debugging

- **Start Agent and Debug**: Starts your local Soar installation with the active
  project and connects the debugger
- **Attach**: Connect to a Soar kernel that is already listening on an SML socket
- **Stepping**: Step by decision cycle, by phase, or out of a substate; continue,
  pause, and restart (`init-soar`)
- **Inspect**: Goal stack in the Call Stack view; working memory, operator, and
  IO link in the Variables view; Watch expressions
- **Debug Console**: Run Soar CLI commands and read the agent's trace output
- **Stop Phase**: Choose the phase Soar stops before and see the current phase
- **Working Memory Graph**: Live graph of working memory that marks changes
  since the last stop

### MCP

A built-in MCP server exposes the extension's functionality to LLM/agent
workflows. VS Code picks it up automatically and runs it on its own Node.js,
always from the installed extension version. For Claude Code, run "Soar: Setup
MCP Server for Claude Code" to write it into the workspace's `.mcp.json`; Claude
Code starts it with `node` from your PATH (Node.js 24.x). After an extension
update, the extension warns if `.mcp.json` still points at an older version. Its
tools fall into three main categories:

- **Datamap**: inspect and edit the working memory structure
- **Project Structure**: query and modify the layout (operators, files, folders)
- **Agent Runtime**: connect to and control a running Soar kernel

For background on the MCP server, see:

> Wray, R. E., Schmidt, M., & Jones, S. J. (2026).
> [Developer-on-the-Loop: Engineering Cognitive Systems with Coding Agents.](https://hal.science/hal-05691375)
> _Advances in Cognitive Systems (ACS), Edinburgh, UK._

## Screenshots

### Commands

![Soar commands in the Command Palette](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-commands.png)

### Datamap Management

![Datamap tree view](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-datamap.png)

### Visual Data Map

![Visual data map of the BW-Hierarchical project next to the project structure and datamap trees](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/datamap-graphical-view.png)

### Code Validation

![Validation diagnostics in the Problems panel](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-problem-panel.png)

### Start and Debug an Agent

![Debugging an agent started with Start Agent and Debug: variables and goal stack, working memory graphs and the Debug Console](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/visual-wm-start-agent-debug.png)

### Debugging (SML Socket)

![Debug adapter — state stack](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-dap-s1.png)

![Debug adapter — state with operator](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-dap-s1-o1.png)

![Debug adapter — substate](https://raw.githubusercontent.com/THA-Embedded-Systems-Lab/soar-code-extension/main/doc/Images/soar-vs-code-extension-dap-s2.png)

## Getting Started

### Prerequisites

- VS Code 1.125.0 or higher
- [Soar](https://github.com/soargroup/soar/) installed, to run and debug agents
- Node.js 24.x, for the MCP server in Claude Code and for development

### Installation

#### From VSIX

1. Download the `.vsix` file from
   [releases](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/releases)
2. Open VS Code
3. Go to Extensions view (`Ctrl+Shift+X`)
4. Click `...` menu → `Install from VSIX`
5. Select the downloaded file

CLI installation via `code --install-extension ./soar-<version>.vsix` in the VS
Code terminal.

#### From Source

```bash
git clone https://github.com/THA-Embedded-Systems-Lab/soar-code-extension.git
cd soar-code-extension
npm install
npm run compile
# Press F5 to launch Extension Development Host
```

#### From VS Code Marketplace (recommended)

Search for the `Soar Development Tools` extension and click install.

### Quick Start

1. **Create a New Project**

   - Open Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
   - Run "Soar: Create New Soar Project"
   - Select a directory and enter your agent name
   - Project structure is automatically generated

2. **Open an Existing Soar Project**

   - Open a folder containing a `.vsa.json` file
   - The extension auto-loads the project structure
   - With several projects in the workspace, run "Soar: Select Soar Project"

3. **View Datamap**

   - Open the Soar sidebar (Soar icon in the Activity Bar)
   - Explore the "Datamap" tree view
   - Right-click to add/edit/delete attributes
   - Click the graph icon in the Datamap title bar for the visual data map

4. **Navigate Project Structure**

   - View the "Project Structure" tree
   - Click files to open them
   - Right-click to add operators, files, or folders

5. **Write Soar Code**

   - Create a `.soar` file
   - Get syntax highlighting automatically
   - Save to validate against datamap

6. **Run and Debug the Agent**
   - Set the path of the Soar CLI in the settings (`soar-dev-tools.executablePath.linux`, `.macos`, or `.windows`)
   - Run "Soar: Start Agent and Debug"
   - Step with the debug toolbar and inspect the agent in the Variables view and
     the working memory graphs

## Usage

### Working with Datamaps

#### View Datamap

The datamap tree shows your agent's working memory structure:

- Root node shows the top-level state
- Attributes appear without the `^` prefix
- ENUMERATION types show possible values
- Operator attributes show operator names

#### Search

Type in the search field at the bottom of the Soar sidebar. It filters the
datamap and the project structure trees at the same time and also matches
enumeration values, so searching for an operator name finds its `^operator` entry.

#### Add Attribute

1. Right-click a SOAR_ID node in the datamap tree
2. Select "Add Attribute"
3. Enter attribute name (e.g., `position`, `status`)
4. Choose type (SOAR_ID, ENUMERATION, INTEGER, FLOAT, STRING)
5. For ENUMERATION, enter comma-separated values
6. Optionally add a comment

#### Add Linked Attribute

1. Right-click a SOAR_ID node
2. Select "Add Linked Attribute"
3. Pick the identifier to link to, then enter the attribute name

The linked attribute shares the target's structure instead of copying it.
"Reveal Link Owner" jumps to the attribute that owns the shared structure.

#### Edit Attribute

1. Right-click an attribute
2. Select "Edit Attribute"
3. Choose what to edit:
   - **Rename**: Change attribute name
   - **Edit Comment**: Add/modify description
   - **Change Type**: Convert to different type (⚠️ may delete children)
   - **Edit Values**: Change the values of an enumeration
   - **Change Parent**: Move the attribute to another identifier, optionally
     keeping a link at the old place

#### Delete Attribute

1. Right-click an attribute
2. Select "Delete Attribute"
3. Confirm (⚠️ deletes all child attributes)

#### View Substate Datamap

1. Right-click a high-level operator in the project structure
2. Select "View Datamap"
3. The visual data map opens at that substate, and the datamap tree switches to it
4. Click the home icon in the Datamap view to return the tree to the root datamap

To see substates inline instead, under their operator in the root datamap, turn
on `soar-dev-tools.datamap.expandHighLevelOperators`.

### Visual Data Map

#### Open the Graph

Run "Soar: Show Visual Data Map" or click its icon in the Datamap view title
bar. The graph shows the active project and updates when the datamap or a
`.soar` file changes. If no project is active, you choose one first.

#### Read the Graph

- Each box is an identifier (SOAR_ID); each row is one attribute. Rows whose
  value is an identifier have an edge to that identifier's box.
- Box colors: state green, operator blue, high-level operator orange (thicker
  border), substate purple.
- Edges: solid lines connect an identifier to the attribute that owns it, dashed
  lines are links (shared structure or back-references such as `^superstate`),
  and dotted purple lines lead from a high-level operator to its substate.
- Hover a row or a box header to see its datamap comment.
- The legend at the bottom left explains the colors and marks.

#### Edit

- Hover a row: ✎ edits the attribute, ✕ deletes it (on a link, ✕ removes only
  the link)
- `+ attribute` and `+ link` at the bottom of a box add an attribute or a
  linked attribute
- Edits use the same dialogs as the tree view and are saved to the `.vsa.json`
  right away. They are not added to the undo history.

#### Rule Usage

With `soar-dev-tools.graph.showRuleUsage` on (the default), rows show how rules
use the attribute:

- **Red stripe**: tested by rules but never created, so those rules can never match
- **Amber stripe**: created but never tested
- **Dimmed italic**: neither tested nor created
- **`T<n> C<n>`**: number of rules that test / create the attribute

Click a row to list these rules in the detail panel. Click a rule to open it at
its line and highlight every attribute it tests (blue) and creates (green).
Click the empty canvas to clear the highlight.

#### Search

Press `Ctrl+F` / `Cmd+F` or click the search icon in the zoom controls. Filter
chips below the input limit results to operators, states, structures,
attributes, values, or rules. Exact matches come first, then similar ones.
Picking a result expands collapsed parents and zooms to it; picking a rule
highlights what it tests and creates.

#### Navigate

- Click the chevron on an identifier row to collapse or expand that subtree
- Drag boxes to rearrange them
- The file icon at the top right of an operator, high-level operator, substate,
  or the root state opens its `.soar` file or reveals its folder

### Debugging an Agent

#### Start an Agent

1. Install Soar and set the path of the Soar CLI in the settings:
   `soar-dev-tools.executablePath.linux`, `.macos`, or `.windows` (for example
   `/usr/local/bin/soar` or `C:\Soar\bin\soar.bat`)
2. Run "Soar: Start Agent and Debug"
3. The extension starts Soar with your project's loader script (`<project>.soar`
   next to the `.vsa.json`), connects the debugger, and opens the working memory
   graphs listed in `soar-dev-tools.workingMemory.defaultViews`
4. The Debug Console shows the agent's startup output, the number of loaded
   rules, and the trace of each run

#### Attach to a Running Kernel

Start Soar with an SML listener, for example `soar -l -p 12121`, and add a
launch configuration:

```json
{
  "type": "soar-sml",
  "request": "launch",
  "name": "Soar: Connect SML Socket",
  "host": "127.0.0.1",
  "port": 12121,
  "agent": "soar"
}
```

#### Start an Agent from launch.json

Add `sourceFile` to a launch configuration to have it start Soar instead of
connecting to a running kernel. To start the active project:

```json
{
  "type": "soar-sml",
  "request": "launch",
  "name": "Soar: Start Active Project",
  "sourceFile": "${command:soar.activeProjectLoader}"
}
```

To start a specific agent, use its loader script, for example
`"sourceFile": "${workspaceFolder}/my-agent.soar"`. Both are also offered as
templates when you add a configuration to `launch.json`.

Without a `launch.json`, pressing `F5` in a `.soar` file starts the active
project if the path of the Soar CLI is set.

The agent uses port 12121, or any free port if that one is taken. Set `port` to
require a specific one.

#### Control the Agent

| Debug action     | Soar                                               |
| ---------------- | -------------------------------------------------- |
| Continue / Pause | `run` / `stop`                                     |
| Step Over        | One decision cycle (`run -d 1`)                    |
| Step Into        | One phase (`run -p 1`)                             |
| Step Out         | Decision cycles until the current substate is gone |
| Restart          | `init-soar`                                        |

The **Soar Stop Phase** view in the Run and Debug sidebar sets the phase Soar
stops before (click a phase). An arrow icon marks the phase the agent is in.

#### Inspect the Agent

- **Call Stack**: one thread per agent, one frame per state of the goal stack
- **Variables**: Working Memory, Operator, and IO Link of the selected state.
  Change the depth with "Soar: Set Variables View Depth" or the `printDepth`
  launch option.
- **Watch**: expressions are printed in the context of the selected state
- **Debug Console**: runs any Soar CLI command, such as `print`, `matches`, or
  `preferences`

All views also update when another client (the Soar CLI, the Java debugger, an
MCP client) runs or steps the agent.

#### Working Memory Graph

- "Soar: Show Working Memory Graph" opens a live, read-only graph of the goal
  stack, drawn like the visual data map. It updates on every stop.
- "Soar: Add Working Memory View" opens a graph for any `print` command, such
  as `print <o> -d 3`.
- Changes since the previous stop are marked: new elements green, removed
  elements red (struck through), proposed operators orange. The counts are shown
  at the top right.
- Identifiers that are empty or cut off by the depth limit are shown as a value
  with a ⤵ button that loads more levels
  (`soar-dev-tools.workingMemory.revealDepth`).
- The goal-stack graph prints `workingMemoryDepth` levels (launch option,
  default 10).

### Working with Project Structure

#### Add Operator

1. Right-click a folder or operator in the project structure
2. Select "Add Operator"
3. Enter operator name
4. A new .soar file is created, and the operator is added to the datamap

#### Add a Substate

Add an operator to an existing operator: the parent becomes a high-level
operator with its own substate folder, source file, and datamap.

#### Move, Rename, Delete

- Drag an operator, file, or folder onto another node to move it. Its files
  move on disk and the datamap follows.
- "Rename" renames the backing file (and the substate folder) and the
  operator's `^name` in the datamap.

#### Find Orphaned Files

1. Click "Find Orphaned Files" in the Project Structure title bar
2. Review list of .soar files not in the project
3. Select files to import
4. Files are added to the project structure

Files matching `.soarignore` (gitignore syntax, next to the `.vsa.json`) are
skipped.

### Code Validation

Validation happens automatically on save:

```soar
sp {example
   (state <s> ^io <io>        # Valid - 'io' in datamap
              ^foo <f>)       # ERROR - 'foo' not in datamap
   (<io> ^input-link <in>)   # Valid
-->
   (<s> ^result ok)
}
```

Errors appear:

- In the editor (red squigglies)
- In the Problems panel (`Ctrl+Shift+M`)
- At the exact attribute location

### Commands

Access via Command Palette (`Ctrl+Shift+P`):

| Command                                  | Description                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Soar: Create New Soar Project`          | Create a project with folders, source files, and a default datamap                                           |
| `Soar: Select Soar Project`              | Choose the active project when the workspace has several                                                     |
| `Soar: Refresh Datamap`                  | Reload datamap from project file                                                                             |
| `Soar: Refresh Project Structure`        | Reload project structure                                                                                     |
| `Soar: View Datamap`                     | Open the visual data map at the node selected in the project structure, or the whole datamap                 |
| `Soar: View Root Datamap`                | Return to root datamap view                                                                                  |
| `Soar: Show Visual Data Map`             | Open the interactive datamap graph                                                                           |
| `Soar: Validate Against Datamap`         | Manually validate current file                                                                               |
| `Soar: Check Project`                    | Run all project-wide checks (datamap + LSP validation, datamap integrity, operator/datamap sync, rule usage) |
| `Soar: Find Orphaned Files`              | Find untracked .soar files                                                                                   |
| `Soar: Find Missing Files`               | Find project files that do not exist on disk                                                                 |
| `Soar: Sync Project Files`               | Import orphaned files                                                                                        |
| `Soar: Start Agent and Debug`            | Start the local Soar installation with the active project and attach the debugger                            |
| `Soar: Show Working Memory Graph`        | Open the live working memory graph of the goal stack (while debugging)                                       |
| `Soar: Add Working Memory View`          | Open a live working memory graph for a `print` command                                                       |
| `Soar: Set Variables View Depth`         | Change the print depth of the Variables view                                                                 |
| `Soar: Setup MCP Server for Claude Code` | Register the MCP server in `.mcp.json` for Claude Code (VS Code needs no setup)                              |
| `Soar: Restart Language Server`          | Restart the Soar language server                                                                             |

## Project File Format

The extension uses VisualSoar's project format (.vsa.json):

```json
{
  "version": "6",
  "datamap": {
    "rootId": "root-state",
    "vertices": [
      {
        "id": "root-state",
        "type": "SOAR_ID",
        "outEdges": [
          {
            "name": "io",
            "toId": "io-vertex",
            "comment": "Input/output interface"
          }
        ]
      }
    ]
  },
  "layout": {
    "type": "OPERATOR_ROOT",
    "id": "root",
    "name": "MyProject",
    "folder": ".",
    "children": []
  }
}
```

**Compatible with VisualSoar 9.6.4** - Projects can be opened in both tools.

## Development

### Setup

```bash
npm install          # Install dependencies
npm run compile      # Compile TypeScript
npm run watch        # Watch mode for development
npm run lint         # Run ESLint
npm test             # Run unit tests (mocha)
npm run test:ci      # Run integration tests (VS Code environment)
```

### Debug Extension

1. Open project in VS Code
2. Press `F5` to launch Extension Development Host
3. Set breakpoints in TypeScript files
4. Test in the debug window

### Testing

The extension has two test configurations:

**Unit Tests** (`npm test`)

- Fast mocha tests that run in Node.js
- Tests for parsers, validators, and core logic
- No VS Code environment required
- Use for TDD and quick feedback
- Includes a smoke test against a real Soar kernel. It uses `SOAR_EXECUTABLE`,
  a sibling checkout (`../Soar/install/bin/soar`), or `soar` on the PATH, and is
  skipped when none is found.

**Integration Tests** (`npm run test:ci`)

- Full VS Code extension host tests
- Tests LSP client/server, tree views, commands
- Runs in headless VS Code environment
- Use for E2E validation

Both test suites run in CI on all platforms (Linux, Windows, macOS).

### Release Process

```bash
npm version <major | minor | patch>
```

This runs lint and unit tests, bumps the version, regenerates `CHANGELOG.md`,
then commits, tags, and pushes. The pushed tag makes CI build and test on all
platforms and publish a GitHub release with the `.vsix`.

### Project Structure

```
src/
├── extension.ts              # Main entry point
├── client/                   # LSP client
├── server/                   # LSP server & parser
├── datamap/                  # Datamap management & visual data map
├── layout/                   # Project structure
├── debug/                    # Debug adapter, Soar process launch, working memory graph
├── mcp/                      # MCP server
└── webview/                  # Graph webview (React)
```

See [doc/ARCHITECTURE.md](doc/ARCHITECTURE.md) for detailed system design.

## VisualSoar Compatibility

✅ **Full bidirectional compatibility** with VisualSoar 9.6.4

- Open VisualSoar projects in VS Code
- Edit projects in VS Code, open in VisualSoar
- Preserves all project metadata
- Supports all node types and vertex types

## Configuration

### Extension Settings

| Setting                                             | Default                                                 | Description                                                                        |
| --------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `soar-dev-tools.maxNumberOfProblems`                | `100`                                                   | Maximum number of problems reported per file                                       |
| `soar-dev-tools.trace.server`                       | `"off"`                                                 | Trace language server communication (`off`, `messages`, `verbose`)                 |
| `soar-dev-tools.datamap.expandHighLevelOperators`   | `false`                                                 | Show high-level operator substates inline in the datamap tree                      |
| `soar-dev-tools.datamap.checkStaleItems`            | `true`                                                  | Report datamap attributes no rule uses during Check Project                        |
| `soar-dev-tools.graph.showRuleUsage`                | `true`                                                  | Visual data map: mark attributes by rule usage and show `T`/`C` badges             |
| `soar-dev-tools.graph.tidyEdges`                    | `true`                                                  | Graphs: order boxes so edges leave their attribute rows with fewer crossings       |
| `soar-dev-tools.executablePath.linux`               | `""`                                                    | Soar CLI used by Start Agent and Debug on Linux (`.macos` and `.windows` likewise) |
| `soar-dev-tools.workingMemory.defaultViews`         | `["print i1 -d 5", "print <o> -d 3", "print <s> -d 3"]` | `print` commands opened as working memory graphs by Start Agent and Debug          |
| `soar-dev-tools.workingMemory.revealDepth`          | `3`                                                     | Levels loaded by an identifier's reveal button                                     |
| `soar-dev-tools.workingMemory.showChanges`          | `true`                                                  | Mark working memory changes since the previous stop                                |
| `soar-dev-tools.workingMemory.foldEmptyIdentifiers` | `true`                                                  | Show empty or cut-off identifiers as values of their parent's row                  |

## Known Issues

- **Large Projects**: Very large projects (>10K lines) may have slow initial validation
- **Foreign Datamaps**: External datamap references not fully implemented yet

## Contributing

Contributions welcome! See [doc/ARCHITECTURE.md](doc/ARCHITECTURE.md) for system design details.

### Development Guidelines

1. Maintain VisualSoar schema compatibility
2. Test with both simple and hierarchical projects
3. Follow existing code patterns
4. Update documentation for new features

## Resources

- [Soar Cognitive Architecture](https://soar.eecs.umich.edu/)
- [VisualSoar](https://github.com/SoarGroup/VisualSoar)
- [VS Code Extension API](https://code.visualstudio.com/api)
- [Project Schema](https://github.com/SoarGroup/VisualSoar/blob/master/doc/project_schema.json)

## License

[License](./LICENSE)

## Documentation

For detailed documentation, see the [doc/](doc/) directory:

- [ARCHITECTURE.md](doc/ARCHITECTURE.md) - System design and implementation
- [FEATURES.md](doc/FEATURES.md) - Feature implementation guide
- [QUICKREF.md](doc/QUICKREF.md) - Quick reference card
- [DATAMAP-CRUD.md](doc/DATAMAP-CRUD.md) - Datamap operations guide
- [VISUALSOAR-INTEGRATION.md](doc/VISUALSOAR-INTEGRATION.md) - VisualSoar compatibility
- [REFERENCES.md](doc/REFERENCES.md) - External resources
