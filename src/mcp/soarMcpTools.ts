export const SOAR_MCP_TOOL_NAMES = {
  datamapGet: 'datamap_get_tree',
  datamapCreateAttribute: 'datamap_create_attribute_vertex',
  datamapCreateLinkedAttribute: 'datamap_create_linked_attribute_edge',
  datamapUpdateAttribute: 'datamap_update_attribute_edge',
  datamapDeleteAttribute: 'datamap_delete_attribute_edge',
  datamapCheckIntegrity: 'datamap_check_integrity',
  projectValidateAgainstDatamap: 'project_validate_soar_files_against_datamap',
  projectGetActive: 'project_get_active_soar_project',
  layoutFindNodes: 'layout_find_nodes',
  layoutAddOperator: 'layout_add_operator_node',
  layoutAddImpasseOperator: 'layout_add_impasse_operator_node',
  layoutAddFile: 'layout_add_production_file_node',
  layoutAddFolder: 'layout_add_folder_node',
  layoutPromoteOperator: 'layout_promote_operator_to_high_level_node',
  agentConnect: 'agent_runtime_connect',
  agentDisconnect: 'agent_runtime_disconnect',
  agentGetStatus: 'agent_runtime_get_status',
  getAgents: 'agent_runtime_list_agents',
  agentRun: 'agent_runtime_run_decision_cycles',
  agentStep: 'agent_runtime_step_decision_cycles',
  agentPause: 'agent_runtime_pause',
  executeCli: 'agent_runtime_exec_cli',
  // Individual Soar CLI command tools (for smaller/local LLMs)
  cliProduction: 'agent_runtime_cli_production',
  cliPrint: 'agent_runtime_cli_print',
  cliPreferences: 'agent_runtime_cli_preferences',
  cliEpmem: 'agent_runtime_cli_epmem',
  cliExplainTrackOperator: 'agent_runtime_cli_explain_track_operator',
  cliExplainUntrackOperator: 'agent_runtime_cli_explain_untrack_operator',
  cliExplainOperator: 'agent_runtime_cli_explain_operator',
  // The question -> datamap -> working memory retrieval of the kernel (`explain question`)
  askAgent: 'ask_agent',
} as const;

export const DEFAULT_PRINT_TARGET = '<s>';

/* The print flags after which Soar refuses a target ("No argument allowed when printing ...") */
const PRINT_FLAGS_WITHOUT_TARGET =
  /(^|\s)(--all|-a|--chunks|-c|--defaults|-D|--justifications|-j|--rl|-r|--template|-T|--user|-u|--stack|-s|--operators|-o|--states|-S|--gds|-g)(?=\s|$)/;

/**
 * The command line of the print tool. Without a target it prints the current state,
 * because 'print --depth 2' alone is a syntax error and bare 'print' lists the productions.
 */
export function buildPrintLine(target?: string, options?: string): string {
  const parts = ['print'];
  const flags = options?.trim();
  if (flags) {
    parts.push(flags);
  }
  if (!flags || !PRINT_FLAGS_WITHOUT_TARGET.test(flags)) {
    parts.push(target?.trim() || DEFAULT_PRINT_TARGET);
  }
  return parts.join(' ');
}

/** Which recorded decisions `explain operator` shows; the kernel defaults to the last 50 that fit a size limit. */
export interface ExplainOperatorWindow {
  json?: boolean;
  last?: unknown;
  start?: unknown;
  stop?: unknown;
}

/**
 * The command line of the explain-operator tool: `explain operator <name> [--json] [--last <n>]
 * [--start <cycle>] [--stop <cycle>]`. Throws if a window value is not a non-negative integer.
 */
export function buildExplainOperatorLine(
  operatorName: string,
  window: ExplainOperatorWindow = {}
): string {
  const parts = ['explain', 'operator', operatorName];
  if (window.json) {
    parts.push('--json');
  }
  for (const [field, flag] of [
    ['last', '--last'],
    ['start', '--start'],
    ['stop', '--stop'],
  ] as const) {
    const value = window[field];
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      throw new Error(`${field} must be a non-negative integer`);
    }
    parts.push(flag, String(value));
  }
  return parts.join(' ');
}

/**
 * Free text as command-line words for the Soar CLI: its tokenizer's specials (; # " | { } \ and line
 * breaks) become spaces, and leading dashes go, which would make a word an option.
 */
export function cliWords(text: string): string {
  return text
    .replace(/[\0;#"|{}\\\n\r]/g, ' ')
    .split(/\s+/)
    .map(word => word.replace(/^-+/, ''))
    .filter(word => word.length > 0)
    .join(' ');
}

/**
 * The command line of ask_agent: `explain question --json <question>`, the question word for word apart
 * from what the CLI cannot take (cliWords). The kernel's defaults apply: the embedding model from its
 * SOAR_EMBEDDING_MODEL, the top 5 datamap targets at a threshold of 0.35, the top state.
 */
export function buildAskAgentLine(question: string): string {
  const words = cliWords(question);
  if (!words) {
    throw new Error("'question' must contain words");
  }
  return `explain question --json ${words}`;
}

/** How long ask_agent waits for the kernel: its first question loads the embedding model. */
export const ASK_AGENT_TIMEOUT_MS = 120_000;

/**
 * ask_agent's result: the kernel's JSON as the text an LLM reads, compact and unchanged (an LLM reads
 * every character of it), and as structured content for a client that reads the elements.
 */
export function asAskAgentResult(output: string) {
  const text = output.trim();
  let evidence: unknown;
  try {
    evidence = JSON.parse(text);
  } catch {
    throw new Error(`explain question returned no JSON: ${text.slice(0, 300)}`);
  }
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    throw new Error(`explain question returned no JSON object: ${text.slice(0, 300)}`);
  }
  return {
    isError: false,
    content: [{ type: 'text' as const, text }],
    structuredContent: evidence as Record<string, unknown>,
  };
}

export const SOAR_MCP_TOOLS = [
  {
    name: SOAR_MCP_TOOL_NAMES.datamapGet,
    description: 'Get datamap tree for a Soar project file',
    inputSchema: {
      type: 'object',
      required: ['projectFile'],
      properties: {
        projectFile: { type: 'string' },
        rootVertexId: { type: 'string' },
        maxDepth: { type: 'integer', minimum: 1, maximum: 20 },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.datamapCreateAttribute,
    description: 'Create a new attribute and target vertex under a SOAR_ID parent',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentVertexId', 'attributeName', 'type'],
      properties: {
        projectFile: { type: 'string' },
        parentVertexId: { type: 'string' },
        attributeName: { type: 'string' },
        type: { type: 'string', enum: ['SOAR_ID', 'ENUMERATION', 'INTEGER', 'FLOAT', 'STRING'] },
        comment: { type: 'string' },
        enumChoices: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.datamapCreateLinkedAttribute,
    description: 'Create a linked attribute edge to an existing SOAR_ID vertex',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentVertexId', 'attributeName', 'targetVertexId'],
      properties: {
        projectFile: { type: 'string' },
        parentVertexId: { type: 'string' },
        attributeName: { type: 'string' },
        targetVertexId: { type: 'string' },
        comment: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.datamapUpdateAttribute,
    description: 'Update attribute name/comment, and enumeration values when applicable',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentVertexId', 'attributeName'],
      properties: {
        projectFile: { type: 'string' },
        parentVertexId: { type: 'string' },
        attributeName: { type: 'string' },
        newAttributeName: { type: 'string' },
        comment: { type: ['string', 'null'] },
        enumChoices: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.datamapDeleteAttribute,
    description: 'Delete attribute edge, and optionally remove only link edge',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentVertexId', 'attributeName'],
      properties: {
        projectFile: { type: 'string' },
        parentVertexId: { type: 'string' },
        attributeName: { type: 'string' },
        removeLinkOnly: { type: 'boolean' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.datamapCheckIntegrity,
    description:
      'Check the datamap for structural integrity problems: dangling linked attributes (edge target missing from the datamap) and linked attributes whose target is not reachable from the datamap root',
    inputSchema: {
      type: 'object',
      required: ['projectFile'],
      properties: {
        projectFile: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.projectValidateAgainstDatamap,
    description:
      'Validate all project Soar files against the project datamap. Also reports datamap structural integrity issues and stale/unused datamap items (attributes never tested or created by any production).',
    inputSchema: {
      type: 'object',
      required: ['projectFile'],
      properties: {
        projectFile: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.projectGetActive,
    description:
      'Get the currently active Soar project from workspace state persisted by the extension',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceRoot: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutFindNodes,
    description:
      'Find layout nodes by node ID or by name (case-insensitive substring match). Returns resolved file paths, parent node ID, and datamap ID. Useful for discovering node IDs before calling other layout tools.',
    inputSchema: {
      type: 'object',
      properties: {
        projectFile: { type: 'string' },
        nodeId: { type: 'string', description: 'Exact node ID to look up' },
        name: {
          type: 'string',
          description: 'Case-insensitive substring to match against node names',
        },
        type: {
          type: 'string',
          enum: [
            'OPERATOR_ROOT',
            'FOLDER',
            'FILE',
            'FILE_OPERATOR',
            'OPERATOR',
            'HIGH_LEVEL_OPERATOR',
            'HIGH_LEVEL_FILE_OPERATOR',
            'IMPASSE_OPERATOR',
            'HIGH_LEVEL_IMPASSE_OPERATOR',
            'LINK',
          ],
          description: 'Optional filter: only return nodes of this type',
        },
        includeChildren: {
          type: 'boolean',
          description: 'If true, recursively include child nodes in each match (default false)',
        },
      },
      required: ['projectFile'],
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutAddOperator,
    description: 'Add an operator node/file under a layout parent node and update datamap',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentNodeId', 'operatorName'],
      properties: {
        projectFile: { type: 'string' },
        parentNodeId: { type: 'string' },
        operatorName: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutAddImpasseOperator,
    description: 'Add an impasse operator node/file under a layout parent node',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentNodeId', 'impasseName'],
      properties: {
        projectFile: { type: 'string' },
        parentNodeId: { type: 'string' },
        impasseName: {
          type: 'string',
          enum: [
            'Impasse__Operator_Tie',
            'Impasse__Operator_Conflict',
            'Impasse__Operator_Constraint-Failure',
            'Impasse__State_No-Change',
          ],
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutAddFile,
    description: 'Add a production file node/file under a layout parent node',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentNodeId', 'fileName'],
      properties: {
        projectFile: { type: 'string' },
        parentNodeId: { type: 'string' },
        fileName: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutAddFolder,
    description: 'Add a folder node/directory under a layout parent node',
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'parentNodeId', 'folderName'],
      properties: {
        projectFile: { type: 'string' },
        parentNodeId: { type: 'string' },
        folderName: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.layoutPromoteOperator,
    description:
      "Promote an existing plain OPERATOR layout node to a HIGH_LEVEL_OPERATOR (substate): creates the operator folder with elaborations.soar and <name>_source.soar, a new substate datamap vertex, and updates the layout. The operator's own .soar file stays where it is. Idempotent: an operator that is already high-level is returned unchanged. Find nodeId with layout_find_nodes. Afterwards, add sub-operators with layout_add_operator_node using this node as parentNodeId.",
    inputSchema: {
      type: 'object',
      required: ['projectFile', 'nodeId'],
      properties: {
        projectFile: { type: 'string' },
        nodeId: { type: 'string', description: 'Layout node id of the OPERATOR to promote' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentConnect,
    description: 'Connect to a running Soar kernel over SML socket for agent runtime control',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', default: '127.0.0.1' },
        port: { type: 'integer', minimum: 1, maximum: 65535, default: 12121 },
        agent: { type: 'string', default: '' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentDisconnect,
    description: 'Disconnect from the Soar SML socket runtime session',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentGetStatus,
    description:
      'Get current agent runtime connection/session state. Requires agent_runtime_connect before.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.getAgents,
    description: 'List Soar agents currently available in the connected runtime',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentRun,
    description: 'Run decision cycles for an agent (or continue running)',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string' },
        count: { type: 'integer', minimum: 1 },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentStep,
    description: 'Step an agent by one or more single decision cycles',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string' },
        count: { type: 'integer', minimum: 1 },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.agentPause,
    description: 'Pause a running Soar agent (issues stop command)',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.executeCli,
    description: 'Evaluate a Soar command line against an agent runtime session',
    inputSchema: {
      type: 'object',
      required: ['line'],
      properties: {
        agent: { type: 'string' },
        line: { type: 'string' },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliProduction,
    description:
      'Run a Soar production command. Sub-commands: break [--clear|--print|--set <prod>], excise [<prod>|--all|--chunks|--default|--never-fired|--rl|--task|--templates|--user], find [--lhs|--rhs] <pattern> [--show-bindings] [--chunks|--nochunks], firing-counts [--all|--chunks|--default|--rl|--task|--templates|--user|--fired] [n|<prod>], matches [--names|--count] <prod> [--timetags|--wmes], memory-usage [<prod>], optimize-attribute [symbol [n]], watch [--disable|--enable] <prod>.',
    inputSchema: {
      type: 'object',
      required: ['subcommand'],
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        subcommand: {
          type: 'string',
          description:
            'The production sub-command and its arguments, e.g. "firing-counts --all" or "excise my*production"',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliPrint,
    description:
      'Print items from production memory or working memory. `target` must be a real Soar identifier (e.g. "S1", "O3"), a production name, a timetag number, or a WME pattern in parentheses (e.g. "(S1 ^operator)") — plain attribute names like "^operator" or bare numbers like "0" are NOT valid targets on their own. `target` is required: use "<s>" for the current state, which is also what an empty target means. ' +
      'Common recipes: print the whole current state 2 levels deep -> target="<s>", options="--depth 2"; print with a tree layout -> target="<s>", options="--tree"; print everything on an identifier including sub-structure -> target="S1", options="--depth 4"; print all WMEs matching a pattern (e.g. every operator WME on S1) -> target="(S1 ^operator)"; print only WMEs, not the augmented identifier -> target="<s>", options="--internal"; print the goal/operator stack -> target="<s>", options="--stack" (add --operators or --states for just one); print a production\'s rule text -> target="my-rule-name". ' +
      'Flags: --all/-a, --chunks/-c, --defaults/-D, --justifications/-j, --rl/-r, --template/-T, --user/-u (production-type filters that list all productions of that type; the target is ignored), --full/-f (full augmented form for identifiers), --filename/-F, --internal/-i (raw WMEs only), --name/-n, --depth/-d <n> (identifier expansion depth), --exact/-e (WME pattern must match exactly, no substructure), --tree/-t (tree layout instead of depth-indented), --varprint/-v (print WME identifiers as variables), --stack/-s (full goal stack, the target is ignored), --operators/-o (operator stack only, with --stack), --states/-S (state stack only, with --stack), --gds (goal dependency set, the target is ignored). ' +
      'Structured output is on by default: the result includes a `names` array of every identifier/timetag mentioned in the output (SML output="structured"), useful for chaining further print/preferences calls without parsing text. Set structuredOutput=false to get plain SML output="raw" text only.',
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        target: {
          type: 'string',
          default: DEFAULT_PRINT_TARGET,
          description:
            'What to print: a production name, identifier (e.g. "S1"), timetag, WME pattern in parentheses (e.g. "(S1 ^operator)"), or "<s>" for the current state. An empty target means "<s>". Do not pass a bare attribute name or number.',
        },
        options: {
          type: 'string',
          description:
            'Additional flags and options, e.g. "--depth 2 --tree" or "--internal" or "--stack"',
        },
        structuredOutput: {
          type: 'boolean',
          description:
            'Defaults to true: requests SML structured output (output="structured") and returns an additional `names` array alongside the text output, listing identifiers/timetags found in the result. Set to false for plain output="raw" text only.',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliPreferences,
    description:
      'Examine preferences supporting an identifier and attribute. These are detail-level flags, not independent switches — pick exactly one from --none/-0 (preferences only, default), --names/-1 (+ which production created each preference), --timetags/-2 (+ timetags), --wmes/-3 (+ the full resulting WMEs). --object/-o is separate and orthogonal: it shows every WME for the identifier itself rather than preferences for one attribute (so "--object --names" means "show all WMEs on this identifier, and use the ^name form", not "combine object detail with names detail"). Example: preferences for the current state\'s ^operator including which rules proposed each candidate -> options="--names" with identifier/attribute both omitted. Defaults to current state ^operator when no args given.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        identifier: {
          type: 'string',
          description: 'Soar identifier, e.g. "S1" or "O3". Omit to use current state.',
        },
        attribute: {
          type: 'string',
          description: 'Attribute to examine, e.g. "operator" or "jug". Omit to use ^operator.',
        },
        options: {
          type: 'string',
          description: 'Detail flags: --none, --names, --timetags, --wmes, --object',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliEpmem,
    description:
      'Control or query episodic memory. Sub-commands: enable/disable/init/close, get <param>, set <param> <value>, stats [<stat>], timers [<timer>], viz <episode-id>, print <episode-id>, backup <file>. Key params: learning (on/off), database (file/memory), path, trigger (dc/output/none), balance [0-1], graph-match (on/off).',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        subcommand: {
          type: 'string',
          description:
            'The epmem sub-command and arguments, e.g. "--enable", "--get learning", "--set learning on", "--stats", "--print 5"',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliExplainTrackOperator,
    description:
      'Manage explain tracking list via `explain track-operator`. With `all=true`, tracks all operators. With `operatorName`, tracks one operator. With neither, returns current tracking list.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        operatorName: {
          type: 'string',
          description: 'Operator name to track, e.g. "move-north"',
        },
        all: {
          type: 'boolean',
          description: 'If true, appends --all to enable tracking all operators',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliExplainUntrackOperator,
    description:
      'Remove one operator from tracking via `explain untrack-operator <name>`. Use `operatorName="all"` to disable all-mode tracking.',
    inputSchema: {
      type: 'object',
      required: ['operatorName'],
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        operatorName: {
          type: 'string',
          description: 'Operator name to untrack, or "all" to disable all-mode',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.cliExplainOperator,
    description:
      'Get the recorded decisions of one operator: in which cycles it was a candidate or won, the conditions its proposal matched, why losers were eliminated, and the selection preferences. Runs `explain operator <name>`. ' +
      'By default it shows only the most recent recorded decisions, at most 50 and at most 40000 characters of them, because a long run records thousands. The output starts with a summary: how many decisions are recorded, in which cycles, how often the operator was selected, ' +
      'how many lie before the shown ones and how often it was selected in the 500 cycles before them, and the exact command for the next page. To page back, call again with `stop` set to the cycle before the first one shown; ' +
      'use `start` and `stop` for a range of cycles, and `last` for a number of decisions of any size (0 shows all, which can be very large); leave `last` out to keep the size limit.',
    inputSchema: {
      type: 'object',
      required: ['operatorName'],
      properties: {
        agent: {
          type: 'string',
          description: 'Agent name (uses current session agent if omitted)',
        },
        operatorName: {
          type: 'string',
          description: 'Operator name to explain, e.g. "move-north"',
        },
        json: {
          type: 'boolean',
          description: 'If true, appends --json for machine-readable output',
        },
        last: {
          type: 'integer',
          minimum: 0,
          description:
            'How many of the most recent recorded decisions to show (--last), whatever their size; 0 shows all. Leave it out for the default, which is limited in size',
        },
        start: {
          type: 'integer',
          minimum: 0,
          description: 'Only decisions from this decision cycle on (--start)',
        },
        stop: {
          type: 'integer',
          minimum: 0,
          description:
            'Only decisions up to this decision cycle (--stop); the cycle before the first one shown pages back',
        },
      },
    },
  },
  {
    name: SOAR_MCP_TOOL_NAMES.askAgent,
    title: 'Ask the Soar agent',
    description:
      "Answers a question about the Soar agent's current state from its working memory, its decision log and its rules. " +
      "Pass the user's question word for word; do not rephrase or translate it. Returns the datamap terms and rule names " +
      'the question matched, and the evidence: WMEs along the matched paths, decisions, candidates, preferences, rules ' +
      'and firing counts of the operators it names, and episodes in which what it names changed, facts from semantic ' +
      "memory, the agent's current deliberation (goal stack, goal, latest decisions, statistics). Each element says how " +
      'it was found (via) and, if it was matched, its alignment score p. Base the answer only on this evidence; if it ' +
      'does not contain the answer, say so.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: "The user's question, word for word" },
      },
      required: ['question'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
] as const;
