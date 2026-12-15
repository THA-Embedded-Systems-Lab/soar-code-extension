## [0.10.0] - 2026-12-15

### Features

- Datamap visualization ([9b55181](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9b5518157bfdba2d72548a11e429d482943e62ca))
- _(debug)_ Start local Soar agent and attach ([2baa09d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2baa09d519544c8c2932f667708ed0732506fbb0))
- _(debug)_ Live working memory graph ([a7e5830](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a7e583004c9e3e5166846f3e5f8c83caf489250b))
- _(debug)_ Bounded working memory depth, reveal and print views ([94553b9](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/94553b959ee9fcd69a69e51fa20a9d1bf37159ee))
- _(debug)_ Working memory change marks ([2108d6a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2108d6a72a7cb6850d50307995d3d4bfcfe12f12))
- _(graph)_ Reduce edge crossings with row-aware ordering ([1f1e668](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1f1e6680dbe10ce635b857a0cb1876ec19366654))
- _(debug)_ Highlight the active stop phase and re-sync on every stop ([3c3c047](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3c3c047cd1131d7730c729b8be7f7ccde59e63db))
- _(debug)_ Track the agent's current phase independently of the stop phase ([fc4d3f9](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/fc4d3f93d7ae24fbbe3aa7b99c5856cc35746ab9))
- _(debug)_ Restart arrow runs init-soar; resync views after any init ([52a9169](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/52a916954f6dd0c39f19d79b1dae3d38a3640a28))
- _(debug)_ Fold empty working memory identifiers into their parent row ([1e4edfb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1e4edfbf33848a5bcc9139fa16b756ecfb95e91c))
- _(graph)_ Replace graph toolbar with settings, zoom-control search and legend ([9bab9b0](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9bab9b00b4ea867b4281a11757c8793240c4a60b))
- _(debug)_ Stream Soar agent output to a terminal and report loaded rules ([ad44997](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ad449971909117ed3156be5e580eefcb76f777a0))
- _(debug)_ Refresh views when someone else runs or steps the agent ([f4796ed](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f4796edb6f28716e3c44a29b82ee79d78a4d81f6))
- _(graph)_ Open the visual data map from View Datamap ([5aa9109](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5aa910950e1e0f302a5db14726c1c33fa8150308))
- _(graph)_ Launch the project selector when no project is active ([b48e660](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b48e660d0d50b880576c21700266257c31a7d88d))
- _(debug)_ Start the active project from launch.json or F5 ([e130164](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e1301649d0ee629ee799bdbf3d890192e8d67df8))

### Bug Fixes

- _(debug)_ Start the selected project; machine-overridable soar path ([6dc8e09](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/6dc8e09834e121087b4a757252a73a948ea5e768))
- _(debug)_ Stop phase is 'propose', not 'proposal' ([e668917](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e6689178101b0f9c6c74ed86a2da56bcae195947))
- _(debug)_ Find the agent's _firstload.soar through the layout tree ([435b1c4](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/435b1c4cf18e41b7cf9a55e48059be79fbe4e564))
- _(debug)_ Step over = 1 decision cycle, step in = 1 phase, step out = leave substate ([ef31dea](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ef31dea7c10dca8072b9cebce71f03ed27de3e92))
- _(debug)_ Continue runs in the background so VS Code shows Pause ([871349e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/871349e5d46ffdf8680dc6e4028a66e9f4a7792d))
- _(debug)_ Drop the 'current' text label; the arrow icon marks the phase ([33b9c9e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/33b9c9e7775ca3373ac642d15f2f340e2ac0c97f))
- _(debug)_ Source <project>.soar instead of _firstload.soar on agent start ([a32f95d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a32f95da24e2d7aaedf31a1b82cc5d32299c9ddd))
- _(debug)_ Quote the source file path passed to the Soar CLI ([f700f38](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f700f38b8871342423d6be8cd5bff65e40cf7dcb))
- _(graph)_ Show impasse and other unreachable substates in the visual data map ([0eb9832](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0eb9832199f020ecb3d20ce11495a3854b882918))
- _(debug)_ Start an agent on a free port instead of reaching another one ([0e78b23](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0e78b2339eed7b4cf24d1157b2fb21fdefb19988))
- _(debug)_ Expand variables in sourceFile and correct the Start Agent template ([606f1a6](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/606f1a670a51849b12c287b7e391ff9a1c154992))

### Refactor

- _(config)_ [**breaking**] Prefix new settings with soar-dev-tools ([822edac](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/822edacd787deeadf809866f788e504babcc6659))
- _(debug)_ Show agent output in the Debug Console instead of a terminal ([8f4162a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8f4162a8146537e2f10a1b8eac47c7704d066267))

### Documentation

- Document the visual data map, debugging and settings in README ([8e007ba](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8e007ba3956a35f309886152d84526e9819c4662))
- Add screenshot of the visual data map ([333af3a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/333af3a7ddb062a87bb208398b34082610418a53))
- Add screenshot of starting and debugging an agent ([fff0752](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/fff075255638311f5b4aa6d2fe01c8d247385cf6))

### Testing

- _(debug)_ Add real-kernel smoke test for water-jug-simple ([335dcb6](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/335dcb6306718f6b6b50f7feb6dbde5722ccbcd7))
- _(graph)_ Compare file targets as native paths ([f890774](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f8907749832f11c7ed26f8ca69a1ff8f525f5a70))
- _(graph)_ Check in test:ci that the visual data map opens and draws ([870e9d3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/870e9d3762f354bded8b77f47a57a055c62d71bf))

### Miscellaneous Tasks

- Update dependencies ([d9570a1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d9570a13087c3949041b633b23a6c60aea92a7a4))

## [0.9.0] - 2026-09-08

### Features

- _(datamap)_ Detect stale/unused datamap items in Check Project ([26f6791](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/26f6791ef06a5501749f69b0952b910ccfbf7c9a))
- _(datamap)_ Add VisualSoar-style datamap usage sweeps ([07d04ed](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/07d04ed255500d2c350d923f31b406f89a6831c0))
- _(datamap)_ Exempt io subtrees from directional usage buckets ([507a68c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/507a68c4b6f410bb58dd580077c3f4039f4714aa))

### Bug Fixes

- _(ci)_ Bump @vscode/test-electron to ^3.1.0 for macOS launch ([a1fc1ca](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a1fc1ca65bfd029c83e6df975c5eda6a65b952d1))
- _(ci)_ Make integration test harness work under ESM ([07348a5](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/07348a59a75f3f8865a0bf83963106e94e7c608f))
- _(ci)_ Move mocha flags to .mocharc.json for Windows ([38a3421](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/38a342170f40a7949b3192886b7c2ef4e8b31292))

### Refactor

- Migrate to ES modules ([0d96e92](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0d96e92e6fe4f476edcd88fa2d702e678fdb3bd1))

### Styling

- Run pre-commit across all files ([2061597](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/20615977498b31957c705b4dccd4a8a1b519051c))

### Miscellaneous Tasks

- Update pre-commit hook versions ([3375f2b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3375f2bfa2056468ed3fc7b7661076a46ea01317))

## [0.8.3] - 2026-09-07

### Features

- _(mcp)_ Default agent_runtime_cli_print to structured output ([1e29c4f](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1e29c4f1771ed08c83c1794f3a26a62a94a8b1cb))

### Bug Fixes

- Soar MCP server config in mcp.json file not automatically generated on extension activation ([8f2d73a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8f2d73a04398adc099197b345db5699df32e8da2))

## [0.8.2] - 2026-07-03

### Features

- Add support for operator-preference tests in Soar grammar ([913a986](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/913a98620d7f9a0c48278d8f08f8447355d252ee))
- Enhance datamap validation and parsing for conjunctive attribute tests ([367946e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/367946e01951d64d0e2550f17608bc71673f7230))
- Implement a persistent search field for datamap and layout trees in a webview ([d91ce33](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d91ce33b3ee478f67ed44c6181c9b9365a58138e))

### Bug Fixes

- Allow self-linked datamap attributes and non-<s> state variable names ([7491536](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/74915361d9a6f5b397e6679d9d94fff0076c0e43))
- Stabilize datamap linked-vertex display names in editor pickers ([9a60cd8](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9a60cd8ac1dc5dbc050dff97beb758d1d39eeb24))
- Update sorting logic in datamap tree provider ([5abc19b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5abc19b12749e944e4185aa2a59641b6640032b3))

### Refactor

- Consolidate project validation commands into a single 'Check Project' command ([e08377d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e08377d2bfca394fb307949daccbbae0413d990c))

### Miscellaneous Tasks

- Update actions/checkout and actions/setup-node to latest version ([3164045](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/31640450fd30365a265323bb83a8fb0f0ead3419))
- Replace legacy agents with git submodule ([83385e0](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/83385e045768814d142c4301bf34a6b63aaa01ea))
- [**breaking**] Rename extension due to vs code marketplace naming conflicts to Soar Development Tools (soar-dev-tools) ([082273c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/082273c7461bf2ba94c0f785aacfad9f6c6bf4a8))

## [0.8.1] - 2026-07-02

### Bug Fixes

- Restore strict typing after dependency update ([4cf07d1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/4cf07d1b9c36efe73b45c71ea6f1f9fefc7a4305))
- Correct extension ID in integration tests ([1f01e4b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1f01e4b7c3259bab6d7c94c02abd04ff7b0b855c))

### Miscellaneous Tasks

- [**breaking**] Upgrade minimal supported vs code version to 1.120+ and increase node to 24.x ([ed90b16](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ed90b160f0643968ace1a358587da4ac64d68ac2))
- [**breaking**] Update deps ([9c8a8c0](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9c8a8c0053ad12805dff569c8906317b66abc500))
- Update vscode engine requirement to ^1.125.0 ([6c4aa48](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/6c4aa48a4f6716a5f36475af839e0e8c1e41400e))

## [0.8.0] - 2026-07-02

### Features

- Add icon for sidebar and vs code marketplace ([52df547](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/52df547b56e415e4db0b1631dc6dd0af1d8cc29f))
- Implement inline high-level operator substate expansion in datamap ([9b8274a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9b8274ac38c2a21a041de8257b0e3781407d010f))
- Operator rename/datamap sync, drag-and-drop move, duplicate guards ([c6584b3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c6584b3e796e2ba87baa04f5f802ae97dd7275d8))
- Add context-aware operator augmentation validation and tests ([272b966](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/272b966896d8782246f1fb516c158c6f1fea6715))
- _(parser)_ [**breaking**] Implement Chevrotain-based lexer and parser for Soar language ([e7a28ff](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e7a28ffb05b140003c6a4b8e601586eb64594610))
- Implement project-wide operator augmentation index for propose/apply consistency checks ([4ab1fd8](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/4ab1fd80e4288f51d0a1c4b3e28f1d1d5a06f38f))

### Bug Fixes

- Change callout in README.md to correctly render in vs code marketplace ([a3bed2a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a3bed2afd9a7b76a050544663e3a640eed2c48a9))
- [**breaking**] Rename from soar-tool to soar-tools ([088785b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/088785b2001611ba9c025aa590bf6d26b0d7c98c))

### Documentation

- Add mcp documentation to README.md ([2a37c42](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2a37c42709054a2bb032e465100f8a3961db1f9f))

## [0.7.1] - 2026-06-22

### Bug Fixes

- Update extension name in tests ([f10ddf7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f10ddf75e7bf4bcef7581fdfc491af0f1e48656c))

### Documentation

- Add images ([9434c9a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9434c9a21d1bd8f51c4206436c3e759f18835b52))
- Update release notes ([ae7e8eb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ae7e8eb4ee6c6d29bf2efb07bc82d0579d35de27))
- Add screenshots ([63b0926](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/63b0926bcf7f4d4d9c1280cbaa1f13e3536610db))

## [0.7.0] - 2026-06-22

### Features

- Add .soarignore file logic (#5, #6) ([2f12e1b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2f12e1be2e4959ee442faf1b86154288ea2131f9))
- _(MCP)_ Implement agent runtime control ([5f3b20e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5f3b20e777bee31dfa2dc260d886c32ae8d521f1))
- Add support for updating enumeration values in datamap attributes ([fc22753](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/fc2275317078be6002ec465630a72480f5d6cdf1))
- Add command to validate selected project against LSP diagnostics ([7ab3dff](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/7ab3dffa6deb37f558ad6ee81a88866c5570e8ed))
- Implement parent reassignment functionality in datamap operations and add corresponding tests ([8ac8324](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8ac832452504b02e7f464f13725c7b17388b41a3))
- _(datamap)_ Improve removal of attributes with links and check integrity of datamap ([dddc357](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/dddc35738779e19298e6a1c8b9f2d0fe3cfa39f7))
- _(mcp)_ Update tool description for smaller llms ([426a19c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/426a19c6a9b4433a4a3be64869ff1cced1095844))
- Sorted view and search for datamap and layout views ([3c47e3d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3c47e3d6ff6decaab0459aebc0fa46d263dae72f))
- _(mcp)_ Add CLI explain commands for operator tracking and explanations ([84d991e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/84d991ec4b8e4af843c23b4dd9ff0c5b20dc5648))
- _(mcp)_ Add layout_find_nodes tool for discovering layout nodes ([0e09854](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0e098546d2bfc67d2156b128a1825f22e06422a5))
- Add Claude style mcp config ([5d89011](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5d89011e65e02a8d7048c5e06c9d4d87fbb0f501))

### Bug Fixes

- Ownership change in linked attributes ([#12](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/12)) ([47cd067](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/47cd067661388fba4dc5a19c7ea435b4ffe111dd))
- Update completion logic and add tests ([ebf7a2d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ebf7a2da4c461e3e20160a2f23794a84e74575a1))
- Orphan files nested path was not split ([#2](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/2)) ([e789345](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e789345e8bb0d336db55dfc4d366dfac932a82c4))
- [**breaking**] Update dependencies via npm audit suggestions ([1d79a03](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1d79a03624ca217a7b5737bd80d9163f4973b6cf))
- Datamap integrity tests ([15fd741](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/15fd741726c91c2f4a312649dbf6be658c416396))
- Io.input-link.<message> <id> datamap and completion logic was wrong ([b5b0bf2](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b5b0bf261a8264651245796bb1859f0c356cbf47))
- Add missing MCP tools to test file ([a1beb79](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a1beb7946858a6d6d267ea1e08561b47456e7231))
- Add CLAUDE.md to markdownlint ignore files ([2d1d54d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2d1d54da77b929955ac9ad2e6fb9d44dddfa47a8))
- Rename from Soar to Soar tools due to occupied extension name in vs marketplace ([2bcdc15](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2bcdc15f419edeb2ea0b9b9d726d57faff5f6203))
- Format changelog in version hook before staging ([5738022](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/57380228cb968ba4130f0d613e5c4ff8ed5193cf))

### Refactor

- Remove legacy helloWorld command from extension ([8853249](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8853249c0fdb7096dbf75b55c1fd19724faa7bec))

### Documentation

- Add 0.6.0 changelog ([91d7626](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/91d7626cfd0be5b6df306abdd24101e97b2b204e))
- Update descriptions and attribute to references ([01b4afc](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/01b4afcc83fac3add32d459b39e830f8cfd4fec4))
- Shorten dev container instructions ([85211fc](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/85211fcf673e54822d025cf13920def7be082c27))
- _(Agents)_ Integrate AGENTS.md and llm.txt into CLAUDE.md ([885094a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/885094a9e8c68f31f1adefac97b64ed8d376504e))

### Miscellaneous Tasks

- Add automatic release note generation ([433db55](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/433db5564e7abf5b887a8a7e78f888ad9c203810))
- Add commit reference to changelog ([c65b9e3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c65b9e3e204d78a026222e4125926188bd91bd67))
- Update version to 0.7.0 in package.json ([9cea2e5](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9cea2e55f1b96389f16b7e12bc4579f572822b5a))
- Remove old tests and disable orphan file tests temporarily ([83b566e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/83b566ecf05d397d1a82900942b9d258ff673fc1))
- Update dependencies ([8e5ac47](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8e5ac479c46069fa5a6e741eb30f7731ea77ceaa))
- Add release automation via npm version <major/minor/patch> ([51e15e7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/51e15e78a84c4c36306ac31048fc5bff9d7dfe06))

### Revert

- Decrease version number for automatic release ([b792042](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b7920427c7f6b6e67b938b34f9a9944c69974da6))

## [0.6.0] - 2026-03-10

### Features

- Initial commit Soar MCP Server ([a8f4f86](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a8f4f864f9de3e335accb8c03364364bce326980))
- _(mcp)_ Add layout management tools ([d96b8f7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d96b8f7ecbe308f98bc3aaccb50dc646c2a5b7e6))
- Add debug adapter protocol via xml sml interface ([50f1f3b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/50f1f3b688dd01e462daa7df776271b37483c3fb))
- Add support for setting variable view depth in Soar SML debug session ([ff93c64](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ff93c649e9b1b31174bc3056641dd2f7744dc221))

### Bug Fixes

- High level operator name to state name not valid with datamap ([fa8be98](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/fa8be98661f9db2999ee3157e6fac5605a678bfb))
- Parallel mcp calls lead to duplicate datamap ids. ([3e6a167](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3e6a1671d04621f264129293ea871fb1dcf68062))
- Remove duplicate ID generation for datamap and layout vertices ([0fc5d5c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0fc5d5c340ec3bd04eb2108c06e13cc6b9acb112))
- Add default rules for legacy agents. ([e3f8f6b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e3f8f6bb8b376a07c81fe1f09cdfdd1cab5d39a8))
- Update dependencies and fix tests ([332b6e5](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/332b6e5c9982b649f48d0b7e43eee7e00c2e964e))

### Documentation

- 0.5.0 changelog ([ac32450](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ac32450935894d96af64c9e95a3a54f7d94e6d3a))
- Add Agents.ms and llm.md ([26296fc](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/26296fc87b0bf0ec5145fbd31e0243ae5054a231))

### Styling

- Fix lint warnings ([f51b3c7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f51b3c7ce8bbdfde63dacc8ae7ec26c4673f7eb2))

## [0.5.0] - 2026-02-16

### Features

- Add impasse operator creation ([fe143cb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/fe143cbd6eecb1c8addc02fc7057750fdec2cec9))

### Bug Fixes

- Update iconography ([#1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/1)) ([a56e238](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a56e2385d39397889f19b6cc03f735fd22d82bd3))

### Refactor

- _(layout)_ Consolidate code and add tests ([3673050](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/36730500a53de88fcfc9d6183210e94525799b8f))

### Documentation

- Update changelog ([c341fdb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c341fdb9bea633c747560ba7800edea604706b98))

### Testing

- Add datamap manipulation test ([93b0e9f](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/93b0e9f1864f5b9cbd4f317ce8885d27da14d847))

### Miscellaneous Tasks

- Prepare 0.5.0 release ([8941438](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8941438661236a56d4d11ed6058e2c61c52d41a4))

## [0.4.1] - 2026-02-16

### Testing

- Extend timeout for undo manager test ([83cf33d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/83cf33d8baddc7626a785d8477f98f2db437bdf7))

### Miscellaneous Tasks

- Add changelog and create changelog configuration ([b06c04d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b06c04df02e40b689c7e431ac6cfa718709cf77a))
- Release 0.4.1 ([0d4bd4e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0d4bd4e94f1045b154c9adecd31c52d5ec96ae67))

## [0.4.0] - 2026-02-15

### Features

- Enhance project loading and datamap validation with new indexing and metadata features ([2bf66b1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2bf66b158ecb5a48b3ef5bf53351b1f0ee8c528b))
- Undo/ redo ([#2](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/2)) ([97702db](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/97702db30a59407087f1a2b993fff4dc826197ca))

### Bug Fixes

- _(parser)_ Enhance parsing logic to handle strings and parentheses correctly; add new test fixtures ([#10](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/10)) ([6b6bf0b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/6b6bf0bb438af28f6d1827738044b5b2e1b93513))
- _(parser)_ Enhance attribute parsing to support path disjunction and update test fixtures ([#11](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/11)) ([7e057ea](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/7e057ea52190d2a0aa775ce75032d7ee018c51ed))
- Use syntax of unmaintained soar extension ([#8](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/8)) ([d5a7cb6](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d5a7cb6f6fc4c56d4a1c7087464aac6969436932))
- Add missing automatic test files ([3523cbd](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3523cbd336918c22b998465f58e697b51dc85a32))
- _(datamap)_ Add test ([#7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/7)) ([70ffe04](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/70ffe04dc3704576974943e0db30cebe30da4dbc))
- _(projectManager)_ Implement file system watcher for active project file changes ([#3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/issues/3)) ([8148e10](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8148e1010132a978419cddf37b212824058f6dec))
- _(undoManager)_ Reduce max stack size from 50 to 25 and update related tests ([c81b98b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c81b98b0d4379d899faf3ef396e203bc50cb196a))

### Other

- Update tests ([edf74a1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/edf74a175be6419b78e3d54673005560f0c81df0))

### Refactor

- Improve test suite setup ([621b9fb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/621b9fb23bc366a80494d568db77ba685ec6be5b))

### Documentation

- Update readme ([aa73bc3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/aa73bc36a14574782ef686885d63d04fd23d5434))

### Miscellaneous Tasks

- Use x server for linux ([ba789e7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ba789e7e1e2bc20cca8f9a9698d67f69e55b12d1))

## [0.3.1] - 2025-12-16

### Miscellaneous Tasks

- Update package version to 0.3.1 and add ajv dependency ([363bcef](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/363bcef34e6d26b59aff4c7d86002ffd1c0c742f))

## [0.3.0] - 2025-12-16

### Features

- _(tests)_ Add SmartSander test case and corresponding fixture for unbound variable diagnostics ([bfd4386](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/bfd438602d641959099e72fbda800b8f020be082))
- _(layout)_ Enhance addFile functionality to support folder path overrides and add programmatic file addition method ([2b4e683](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2b4e683206d4aca9752b4d68b46931aca7b91c37))
- _(source-scripts)_ Implement source script management and diagnostics analysis ([f00d4f1](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f00d4f156387a6a686fd8109464e8dba7466d0c6))
- _(definition-provider)_ Add definition provider for source scripts and corresponding tests ([baebd65](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/baebd65b13952a2c9d554e53c25f7319e01c4a62))
- _(validation)_ [**breaking**] Implement project schema validation and diagnostics reporting ([3c2957c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3c2957c6f473015879aa27adc5e6432b64dfe45a))

### Bug Fixes

- Resolve testing timeout issues ([74d4233](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/74d423360731b180283cbea2842d0ad6168cb72f))
- _(layout)_ Update source reference management and ensure directory creation for new files ([f93f373](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f93f3733a9f3def688a1c9817dd57ddecc48fdd9))

## [0.2.1] - 2025-12-06

### Features

- _(datamap)_ Enhance linked attribute functionality and add CRUD tests ([a32a957](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a32a9576f48b6c371b83d94da4c41a9c465484dc))
- _(datamap)_ Add hasLinkedSiblings attribute and update tree view representation ([98a8d96](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/98a8d969e9c6e967a133525cefda73de8ef227d9))
- Update version to 0.2.1 and change icon for SOAR_ID type in datamap tree view ([a070261](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a0702612cde0be90a7eff4fbc734cc6612251281))

### Bug Fixes

- _(projectManager)_ Implement active project change event and refactor project loading logic ([3bf01ed](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3bf01edb75e98697b4cd66970bc14bed4d61a29d))

### Testing

- Add water jug simple for linked test ([ee5f166](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ee5f166acd918ca83d92dd5d74a58215d8af313f))

## [0.2.0] - 2025-12-05

### Features

- _(parser)_ Enhance attribute parsing to support context-aware attributes and multiple values ([d0c8e48](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d0c8e484c3905d3cefa22bf225ea2b9615ac08e3))
- _(parser)_ Enhance context attribute parsing to support new patterns and multiple values ([9f115d3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9f115d328a3888dcd92b1417baed8143f2ab18da))
- _(parser)_ Skip validation for '-' in attributes and add tests for WME removal ([f4e95d9](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f4e95d9f6777e0fcd9dd58ce52987dc945d226a9))
- _(parser)_ Update validation command to target selected project instead of workspace ([cf821ec](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/cf821ecb1d790376fb028f0913b0a8dd440c0c9b))
- _(parser)_ Enhance project loading by adding recursive search for project files in subdirectories ([f51c219](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f51c2198f81559bca90f7f974bbcb8e77b5d273d))
- Add project creation command and test ([ce2fee9](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/ce2fee994840a432557b0073b5a3b414c52cfe30))
- _(tests)_ Add validation test for created project without datamap errors ([faae259](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/faae259aa68cde4df7f71310cc1bec1f3cbbad95))
- _(tests)_ Add tests for deleting operators and restoring initial state ([848504d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/848504ddc7cbdd714d9d534de33b08a2219ec64f))
- _(layout)_ Enhance layout view to highlight currently viewed datamap ([28de2e3](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/28de2e354ac2444caaecde28309ea72224dbe179))
- _(datamap)_ Improve datamap ID handling and update layout view messaging ([767a4da](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/767a4da7168bf8fb1def051cd7416f07f2a0e64b))
- _(commands)_ Remove 'Add Substate' command from extension and package.json ([845e1fd](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/845e1fd958c11421cea38b8fcfa2fed9b3f1328e))
- _(lsp)_ Implement project change notification handling in LSP server and improve context aware autocompletions ([785252d](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/785252d4699adda8bd8aa4a2d67eae0bb9c15ba4))
- _(datamap)_ Enhance attribute validation with detailed error messages and path analysis ([0449049](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0449049cac9706d93e8a2d560d0cb7ba6fdd5252))
- _(tests)_ Add unit tests for completion logic and datamap attribute suggestions ([5e08608](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5e08608b8171b1127f0ac6c9c2ffb313e6369e37))
- _(datamap)_ Add validation for unbound variables in production attributes ([e52e35e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e52e35ef005483636c4af7e198751df38003770d))
- _(datamap)_ Escalate missing LSP in completion tests to failure; reduce logging for tests ([92df03c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/92df03c7207bde816545f8c377b0938c1228158b))
- Add VisualSoar feature specification document ([6505fbe](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/6505fbe050a86fe0139194a5832579654e01752c))
- _(validation)_ Add command to find missing files and validate project structure ([82c9f7e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/82c9f7e5ff02c6d7ae1da40ab367cbdbbeee384f))
- _(schema)_ Add project schema for VisualSoar with detailed definitions and properties ([43863e4](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/43863e4282dcaa617042937d3c47c855f29ba52e))
- _(validation)_ Enhance datamap validation to include document text for precise error reporting ([0e85066](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0e85066e89504d4f4e5ebf8215766bf3389e8276))
- _(validation)_ Enhance enumeration validation to utilize variable bindings for context ([49c8f0a](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/49c8f0a8406cacc481210290c64962255dd9ec36))
- _(validation)_ Improve error reporting by adding precise attribute range detection ([e66ce58](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/e66ce582600351ce3ac88ab12a5254bc250c2299))
- _(parser)_ Implement comment stripping to preserve line structure during parsing ([d44a25e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d44a25e00ab3041dec7d474697784e55d8b513df))
- _(docs)_ Update VisualSoar feature specification to a comparison format with VS Code Extension ([4c6ff71](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/4c6ff71f64c55bd01f22d97e54c1a3a7f5dd6d0f))
- _(package)_ Update version to 0.2.0 ([1f3bc7e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1f3bc7e9760b699c7a94b9023349532cde6c8e73))

### Bug Fixes

- Increase timeout duration ([b54f733](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b54f733b3eb9511833267461b645d35d9ab6150a))
- _(tests)_ Correct attribute completion syntax in test cases ([a216daa](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a216daa8a7d4d2274582b1899844a9d66e1b48fe))
- _(tests)_ Increase tests and add missing parenthesis ([a15c963](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/a15c963c52f80c64c744999abd4ec36928558eb2))

### Refactor

- _(parser)_ Streamline validation methods and enhance enumeration checks ([8a6ff2e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8a6ff2eb2a662bdd1a7222a270bc1d6a7fe5ac1a))
- _(tests)_ Remove typo validation in test project ([acaeafd](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/acaeafd7d05017d055ebf7c46f9cf337cf596cac))

### Testing

- _(parser)_ Add enumeration error detection for project validation ([1e477e6](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/1e477e643d38c7a7c0ecdf9e9ae5b4723e29efe1))
- Add test for operator and high level operator creation ([617c522](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/617c522bd2c768e6e0d9d7579edebcbd1e95a3fb))

### Miscellaneous Tasks

- Reduce dependency and reduce trigger frequency ([b94099b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/b94099ba81fd1815e5dd9dbfffe5bde81fd6becd))
- Update code formatting ([36e234e](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/36e234e031d42abfa3fd7590728a39afabea00a2))

## [0.1.8] - 2025-12-03

### Features

- Implement project management features including project selection and loading from file ([d93f3dd](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d93f3dd1456e369dff366e0a8422163128ab69f6))

## [0.1.7] - 2025-12-03

### Features

- Enhance collectProjectFiles method to include parent folder path and improve orphaned files report formatting ([978d7f8](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/978d7f83e745d0b3297e4efd733db94e0b65fe50))

### Bug Fixes

- Update version number to 0.1.7 in package.json ([0e5dae5](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0e5dae55b48a6f3231b77aa414d39b9b4675bfc2))

## [0.1.5] - 2025-12-03

### Features

- Add layout tree provider and project synchronization utilities ([872b89c](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/872b89c3353f1c3544a611a0c44902ed222765e8))
- Add commands to view datamap and root datamap in the layout ([4537e2f](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/4537e2f0940f54536bd5b0dc4f1bdc4185c434e0))
- Enhance datamap validation with detailed error range and improve parser position calculations ([20fe1fd](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/20fe1fd6cc70181696e5c3c4e844988234ce3ba5))
- Add CI workflow for build, test, and linting processes ([2f0b0a5](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/2f0b0a5f45120fbb38bafcc56396662b4e84535b))
- Update version to 0.1.4, change activation event, and add restart command for LSP client ([0d01531](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/0d01531d5173aacd80a9932daa44165c9acd3239))
- Add MIT license and update publisher and repository details in package.json ([d0ce063](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/d0ce063c5c43b07be51dbbe137bf07aa86437da3))
- Enhance CI workflow with release job and update Node.js caching ([8b83dca](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/8b83dca185202b50e2ea7b5ec4971fb7a1721ee0))

### Bug Fixes

- Update validation message and severity for missing attributes in datamap ([c5918cb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c5918cbc3068dddf67d755c6a34011ead664aa40))
- Enhance LayoutTreeItem to support parent path for file resource URIs ([23857ef](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/23857ef6667c15830f3e6119467961442833f349))
- Remove Java feature configuration from devcontainer setup ([5a5a1e9](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5a5a1e9956569ea790edbbd7ad246acc9c5878d2))
- Dependency ([6331690](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/633169097fbf957edc74a4c221b9c4e7760331e1))
- Align lock file with package.json ([5a01bcf](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/5a01bcfa0c55ea921463c3fcbe9fc4d21321bd57))
- Standardize quotes and remove redundant linting steps in CI workflow ([88387a7](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/88387a741abbda014b0d8ea6a81a79527aabe9b0))
- Update CI workflow to use Node.js 20.x and streamline test execution ([618940b](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/618940b59240661e859a967c8b20ff17b5073708))
- Remove pre-commit checks from CI workflow ([f526482](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/f526482b1d85f67b8427ac699a27b94174358ec9))
- Update publisher name and repository URL in package.json; correct extension identifier in tests ([9847333](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/9847333d37c2c1391c2c0efaab801fa9f45d76f4))
- Update version number to 0.1.5 in package.json ([c5e5865](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/c5e58655ee80af92a9ed642a623ddd34dbaeaebd))

### Documentation

- Update documentation ([3eeb1cb](https://github.com/THA-Embedded-Systems-Lab/soar-code-extension/commit/3eeb1cb6e3b4b577e73d91549781d29aefdabda5))
