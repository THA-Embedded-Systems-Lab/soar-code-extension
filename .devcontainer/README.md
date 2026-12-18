# DevContainer

Develops inside Docker with Node.js 22 (Debian bookworm, pinned by digest in `Dockerfile`) and all npm dependencies installed.

## Requirements

- Docker
- VS Code with the Dev Containers extension (`ms-vscode-remote.remote-containers`)

## Usage

Open the folder in VS Code and click **"Reopen in Container"** when prompted, or use
`Ctrl+Shift+P` → `Dev Containers: Reopen in Container`.

First run pulls the base image and runs `npm install` — takes 2–5 minutes. Subsequent opens are instant.

## What's inside

- Node.js 22, npm, TypeScript
- Soar 9.6.5 kernel + CLI, built from the `releases/9.6.5` tag at image build time into `/opt/soar`
  (`SOAR_EXECUTABLE` points to it; change `SOAR_TAG` in `Dockerfile` to update)
- `xvfb`, the Electron libraries and `fonts-dejavu-core` (VS Code integration tests, docs screenshots)
- ESLint, Prettier and markdownlint VS Code extensions

## Common commands

```bash
npm run compile   # build
npm run watch     # watch mode
npm test          # unit tests
xvfb-run -a --server-args="-screen 0 3000x1900x24" npm run docs:screenshots   # regenerate doc/Images/generated (2880x1800)
```

Press `F5` to debug the extension. The integrated terminal runs inside the container; workspace
files are bind-mounted so changes persist on the host.

## Rebuilding

After editing `devcontainer.json`: `Ctrl+Shift+P` → `Dev Containers: Rebuild Container`.
