import * as vscode from 'vscode';
import { SmlArgument, SmlSocketClient } from './smlSocketClient.js';
import {
  findRootIds,
  mergeWmes,
  normalizePrintLine,
  parseWmesFromXml,
  WorkingMemorySnapshot,
} from './workingMemory.js';
import { AgentLog, agentLogs } from './agentLog.js';
import {
  chooseSoarPort,
  DEFAULT_SOAR_PORT,
  launchSoarProcess,
  platformSettingSuffix,
  SoarProcessHandle,
} from './soarProcessLauncher.js';

type DapMessageType = 'request' | 'response' | 'event';

interface DapProtocolMessage {
  readonly seq: number;
  readonly type: DapMessageType;
}

interface DapRequest<TArgs = unknown> extends DapProtocolMessage {
  readonly type: 'request';
  readonly command: string;
  readonly arguments?: TArgs;
}

interface DapResponse<TBody = unknown> extends DapProtocolMessage {
  readonly type: 'response';
  readonly requestSeq: number;
  readonly command: string;
  readonly success: boolean;
  readonly message?: string;
  readonly body?: TBody;
}

interface DapEvent<TBody = unknown> extends DapProtocolMessage {
  readonly type: 'event';
  readonly event: string;
  readonly body?: TBody;
}

interface SoarLaunchRequestArguments {
  readonly host?: string;
  readonly port?: number;
  readonly agent?: string;
  readonly stopOnEntry?: boolean;
  readonly printDepth?: number;
  readonly printTree?: boolean;
  readonly cwd?: string;
  readonly soarProcessId?: string;
}

interface SmlDebugConfiguration extends vscode.DebugConfiguration {
  type: 'soar-sml';
  request: 'launch' | 'attach';
  name: string;
  host?: string;
  port?: number;
  agent?: string;
  stopOnEntry?: boolean;
  printDepth?: number;
  printTree?: boolean;
  cwd?: string;
  soarProcessId?: string;
  workingMemoryDepth?: number;
  workingMemoryViews?: string[];
}

/** `SmlCallOptions.timeoutMs` value for calls that legitimately block (a free-running `run`). */
const NO_TIMEOUT = 0;

const SOAR_PHASES = ['input', 'propose', 'decision', 'apply', 'output'] as const;
type SoarPhase = (typeof SOAR_PHASES)[number];

/**
 * Maps a kernel phase event to "the phase the agent is in / about to execute":
 * `before-X-phase` → X, `after-X-phase` → the phase following X.
 */
export function parsePhaseEvent(xml: string): SoarPhase | undefined {
  const match =
    /<arg param="eventid">(before|after)-(input|propose|decide|apply|output)-phase</.exec(xml);
  if (!match) {
    return undefined;
  }
  const phase: SoarPhase = match[2] === 'decide' ? 'decision' : (match[2] as SoarPhase);
  if (match[1] === 'before') {
    return phase;
  }
  return SOAR_PHASES[(SOAR_PHASES.indexOf(phase) + 1) % SOAR_PHASES.length];
}

/** Text of a kernel `print` event (trace output of a run), XML-unescaped; undefined for other calls. */
export function parsePrintEvent(xml: string): string | undefined {
  if (!/<arg param="eventid"[^>]*>print</.test(xml)) {
    return undefined;
  }
  const match = /<arg param="message"[^>]*>([\s\S]*?)<\/arg>/.exec(xml);
  if (!match) {
    return undefined;
  }
  return match[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Commands whose invocation and result are echoed to the Debug Console, like a CLI transcript. */
const ECHOED_COMMAND = /^(run|init-soar|stop)\b/;

interface DapWorkingMemoryArguments {
  /** User print commands (a custom view). Omitted: the goal-stack graph. */
  readonly lines?: readonly string[];
  /** `-d` for the goal-stack graph (default 10). */
  readonly depth?: number;
  /** Identifiers to expand further (the webview "reveal" button). */
  readonly reveal?: { readonly ids?: readonly string[]; readonly depth?: number };
}

interface DapStackTraceArguments {
  readonly threadId?: number;
}

interface DapEvaluateArguments {
  readonly expression?: string;
  readonly context?: string;
  readonly frameId?: number;
}

interface DapContinueArguments {
  readonly threadId?: number;
}

interface DapPauseArguments {
  readonly threadId?: number;
}

interface DapScopesArguments {
  readonly frameId?: number;
}

interface DapSetVariablesDepthArguments {
  readonly depth?: number;
}

interface DapVariable {
  readonly name: string;
  readonly value: string;
  readonly variablesReference: number;
}

interface DapStackFrame {
  readonly id: number;
  readonly name: string;
  readonly line: number;
  readonly column: number;
}

interface DapScope {
  readonly name: string;
  readonly variablesReference: number;
  readonly expensive: boolean;
}

interface DapThread {
  readonly id: number;
  readonly name: string;
}

interface ParsedWme {
  readonly lhs: string;
  readonly attribute: string;
  readonly rhs: string;
}

interface StateSnapshot {
  readonly stateId: string;
  readonly superstateId?: string;
  readonly operatorId?: string;
}

interface FrameContext {
  readonly agentName: string;
  readonly stateId: string;
}

interface VariableReferenceContext {
  readonly kind: 'scope-wm' | 'scope-operator' | 'scope-io' | 'identifier';
  readonly agentName: string;
  readonly stateId?: string;
  readonly identifier?: string;
}

interface EvaluateContext {
  readonly agentName: string;
  readonly stateId?: string;
}

const MIN_VARIABLE_REFERENCE = 100;

export class SoarSmlDebugAdapter implements vscode.DebugAdapter {
  private readonly emitter = new vscode.EventEmitter<vscode.DebugProtocolMessage>();
  private readonly outputChannel = vscode.window.createOutputChannel('Soar SML Debug Adapter');
  private outgoingSeq = 1;
  private client: SmlSocketClient | undefined;
  private currentAgent = 'soar';
  private printDepth = 2;
  private printTree = true;
  private isRunning = false;
  private nextVariablesReference = MIN_VARIABLE_REFERENCE;
  private readonly agentThreadIds = new Map<string, number>();
  private readonly threadIdToAgent = new Map<number, string>();
  private readonly stateFrameIds = new Map<string, number>();
  private readonly frameIdToState = new Map<number, FrameContext>();
  private readonly variableRefByObjectKey = new Map<string, number>();
  private readonly variableContextByRef = new Map<number, VariableReferenceContext>();
  private readonly stateSnapshots = new Map<string, StateSnapshot>();
  /** Incremented on every stop; lets working memory views tell "agent ran" from "re-read". */
  private stopSeq = 0;
  /** Phase the agent is in / about to execute, from the kernel's phase events. */
  private currentPhase: SoarPhase | undefined;
  private stepOutCancelled = false;
  /** Incremented when the agent is re-initialized; views drop everything they cached about the old run. */
  private epoch = 0;
  private reinitWaiters: Array<() => void> = [];
  private phaseEventTimer: NodeJS.Timeout | undefined;
  private unsubscribeCalls: (() => void) | undefined;
  private readonly goalStacksByAgent = new Map<string, readonly string[]>();
  /** Log of the Soar process we spawned (spawn mode only); shown in the Debug Console. */
  private agentLog: AgentLog | undefined;
  /** Runs this adapter started itself (step/continue); their run-ends are reported by the request. */
  private ownRunDepth = 0;
  private externalRunTimer: NodeJS.Timeout | undefined;

  public readonly onDidSendMessage = this.emitter.event;

  public dispose(): void {
    this.client?.disconnect();
    this.emitter.dispose();
    this.outputChannel.dispose();
  }

  public handleMessage(message: vscode.DebugProtocolMessage): void {
    const request = message as unknown as DapRequest;
    if (request.type !== 'request') {
      return;
    }

    void this.dispatchRequest(request);
  }

  private async dispatchRequest(request: DapRequest): Promise<void> {
    try {
      switch (request.command) {
        case 'initialize':
          this.sendResponse(request, {
            supportsConfigurationDoneRequest: true,
            supportsEvaluateForHovers: true,
            supportsInvalidatedEvent: true,
            supportsStepBack: false,
            supportsRestartRequest: true,
            supportsSetVariable: false,
          });
          this.sendEvent('initialized');
          return;
        case 'launch':
        case 'attach':
          await this.handleLaunch(request as DapRequest<SoarLaunchRequestArguments>);
          return;
        case 'setBreakpoints':
          this.sendResponse(request, { breakpoints: [] });
          return;
        case 'setExceptionBreakpoints':
          this.sendResponse(request, { breakpoints: [] });
          return;
        case 'configurationDone':
          this.sendResponse(request, {});
          return;
        case 'threads':
          await this.handleThreads(request);
          return;
        case 'stackTrace':
          await this.handleStackTrace(request as DapRequest<DapStackTraceArguments>);
          return;
        case 'scopes':
          await this.handleScopes(request as DapRequest<DapScopesArguments>);
          return;
        case 'variables':
          await this.handleVariables(request as DapRequest<{ variablesReference?: number }>);
          return;
        case 'continue':
          await this.handleContinue(request as DapRequest<DapContinueArguments>);
          return;
        case 'next':
        case 'stepIn':
        case 'stepOut':
          await this.handleSingleStep(request);
          return;
        case 'pause':
          await this.handlePause(request as DapRequest<DapPauseArguments>);
          return;
        case 'evaluate':
          await this.handleEvaluate(request as DapRequest<DapEvaluateArguments>);
          return;
        case 'soarWorkingMemory':
          this.sendResponse(
            request,
            await this.collectWorkingMemory(
              request.arguments as DapWorkingMemoryArguments | undefined
            )
          );
          return;
        case 'soarSetVariablesDepth':
          this.handleSetVariablesDepth(request as DapRequest<DapSetVariablesDepthArguments>);
          return;
        case 'restart':
          await this.handleRestart(request);
          return;
        case 'disconnect':
          this.handleDisconnect(request);
          return;
        default:
          this.sendErrorResponse(request, `Unsupported request: ${request.command}`);
      }
    } catch (error: any) {
      this.outputChannel.appendLine(`[error] ${error.message}`);
      this.sendErrorResponse(request, error.message ?? 'Unhandled debug adapter error');
    }
  }

  private async handleLaunch(request: DapRequest<SoarLaunchRequestArguments>): Promise<void> {
    const args = request.arguments ?? {};
    const host = args.host ?? '127.0.0.1';
    const port = args.port ?? 12121;
    this.currentAgent = args.agent ?? 'soar';
    this.printDepth = Number.isFinite(args.printDepth)
      ? Math.max(0, Math.floor(args.printDepth!))
      : 2;
    this.printTree = args.printTree ?? true;

    this.client = new SmlSocketClient({
      host,
      port,
    });

    await this.client.connect();

    const versionResponse = await this.client.call('version');
    if (versionResponse.errorText) {
      throw new Error(`Kernel returned error for version: ${versionResponse.errorText}`);
    }

    this.agentLog = args.soarProcessId ? agentLogs.get(args.soarProcessId) : undefined;
    this.agentLog?.attach((output, category) => this.sendEvent('output', { category, output }));
    await this.subscribeToPhaseEvents(args.soarProcessId !== undefined);

    this.outputChannel.appendLine(
      `[info] connected to ${host}:${port} (version=${versionResponse.result?.text ?? 'unknown'})`
    );

    this.sendResponse(request, {});
    this.isRunning = false;
    await this.refreshExecutionContext();
    this.sendStoppedEvent('entry');
    if (args.soarProcessId) {
      await this.reportLoadedRules(this.agentLog);
    }
  }

  /** Writes a summary of the productions the kernel actually holds to the Debug Console. */
  private async reportLoadedRules(log: AgentLog | undefined): Promise<void> {
    if (!log) {
      return;
    }
    try {
      // `print --all --name` lists every production name (user, default, chunks, ...).
      const names = (await this.runCmdline('print --all --name'))
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);
      if (names.length === 0) {
        log.writeInfo('WARNING: kernel holds 0 productions - the source file loaded no rules.');
      } else {
        log.writeInfo(`${names.length} productions loaded in the kernel.`);
      }
    } catch (error: any) {
      log.writeInfo(`could not verify loaded rules: ${error?.message ?? String(error)}`);
    }
  }

  private async handleThreads(request: DapRequest): Promise<void> {
    const agents = await this.getAgentList();
    if (agents.length > 0) {
      this.currentAgent = this.pickCurrentAgent(agents);
    }

    const threads: DapThread[] = agents.map(agentName => ({
      id: this.getOrCreateAgentThreadId(agentName),
      name: agentName,
    }));

    this.sendResponse(request, { threads });
  }

  private async handleStackTrace(request: DapRequest<DapStackTraceArguments>): Promise<void> {
    const agentName = await this.resolveAgentForThread(request.arguments?.threadId);
    this.currentAgent = agentName;
    const stack = await this.getGoalStackForAgent(agentName);
    const stackFrames = [...stack].reverse().map((stateId, index) => {
      const frameId = this.getOrCreateFrameId(agentName, stateId);
      const snapshot = this.stateSnapshots.get(this.buildStateKey(agentName, stateId));
      const name = snapshot?.operatorId ? `${stateId} [${snapshot.operatorId}]` : stateId;
      return {
        id: frameId,
        name,
        line: index + 1,
        column: 1,
      } satisfies DapStackFrame;
    });

    if (stackFrames.length === 0) {
      const fallbackState = await this.resolveCurrentStateId(agentName);
      if (fallbackState) {
        stackFrames.push({
          id: this.getOrCreateFrameId(agentName, fallbackState),
          name: fallbackState,
          line: 1,
          column: 1,
        });
      }
    }

    this.sendResponse(request, {
      stackFrames,
      totalFrames: stackFrames.length,
    });
  }

  private async handleVariables(
    request: DapRequest<{ variablesReference?: number }>
  ): Promise<void> {
    const reference = request.arguments?.variablesReference ?? 0;
    const context = this.variableContextByRef.get(reference);
    const variables = context ? await this.resolveVariablesForReference(context) : [];
    this.sendResponse(request, {
      variables: variables.map(variable => ({
        name: variable.name,
        value: variable.value,
        variablesReference: variable.variablesReference,
      })),
    });
  }

  private async handleScopes(request: DapRequest<DapScopesArguments>): Promise<void> {
    const frameId = request.arguments?.frameId;
    if (!frameId) {
      this.sendResponse(request, { scopes: [] });
      return;
    }

    const frame = this.frameIdToState.get(frameId);
    if (!frame) {
      this.sendResponse(request, { scopes: [] });
      return;
    }

    const wmRef = this.getOrCreateVariablesReference(
      `scope:wm:${frame.agentName}:${frame.stateId}`,
      {
        kind: 'scope-wm',
        agentName: frame.agentName,
        stateId: frame.stateId,
      }
    );
    const opRef = this.getOrCreateVariablesReference(
      `scope:operator:${frame.agentName}:${frame.stateId}`,
      {
        kind: 'scope-operator',
        agentName: frame.agentName,
        stateId: frame.stateId,
      }
    );
    const ioRef = this.getOrCreateVariablesReference(
      `scope:io:${frame.agentName}:${frame.stateId}`,
      {
        kind: 'scope-io',
        agentName: frame.agentName,
        stateId: frame.stateId,
      }
    );

    const scopes: DapScope[] = [
      {
        name: 'Working Memory',
        variablesReference: wmRef,
        expensive: false,
      },
      {
        name: 'Operator',
        variablesReference: opRef,
        expensive: false,
      },
      {
        name: 'IO Link',
        variablesReference: ioRef,
        expensive: false,
      },
    ];

    this.sendResponse(request, {
      scopes,
    });
  }

  private async stepOutOfSubstate(agent: string): Promise<void> {
    const MAX_CYCLES = 1000;
    const stackDepth = (await this.getGoalStackForAgent(agent)).length;
    this.stepOutCancelled = false;
    if (stackDepth <= 1) {
      await this.runCmdline('run -d 1', agent);
      return;
    }
    for (let i = 0; i < MAX_CYCLES && !this.stepOutCancelled; i++) {
      await this.runCmdline('run -d 1', agent);
      this.clearExecutionSnapshots();
      if ((await this.getGoalStackForAgent(agent)).length < stackDepth) {
        return;
      }
    }
  }

  /**
   * `run` blocks until the agent stops, so it is started in the background: replying right away
   * plus the `continued` event is what makes VS Code switch its Continue button to Pause. When the
   * kernel finally returns (user pause, halt, or the run ending on its own) the stop is reported.
   */
  private async handleContinue(request: DapRequest<DapContinueArguments>): Promise<void> {
    const agentName = await this.resolveAgentForThread(request.arguments?.threadId);
    this.currentAgent = agentName;
    if (!this.isRunning) {
      this.isRunning = true;
      void this.runUntilStopped(agentName);
    }
    this.sendResponse(request, { allThreadsContinued: true });
    this.sendEvent('continued', {
      threadId: this.getOrCreateAgentThreadId(agentName),
      allThreadsContinued: true,
    });
  }

  private async runUntilStopped(agentName: string): Promise<void> {
    try {
      await this.runCmdline('run', agentName, NO_TIMEOUT);
    } catch (error: any) {
      this.outputChannel.appendLine(`[error] run failed: ${error?.message ?? String(error)}`);
    }
    // The kernel is the source of truth: it returned, so the agent is stopped.
    this.isRunning = false;
    try {
      await this.refreshExecutionContext();
    } catch (error: any) {
      this.outputChannel.appendLine(`[error] ${error?.message ?? String(error)}`);
    }
    this.sendStoppedEvent('pause');
  }

  /**
   * DAP step requests → Soar run commands:
   * - `next` (step over): one decision cycle (`run -d 1`)
   * - `stepIn`: one phase (`run -p 1`)
   * - `stepOut`: decision cycles until the current substate is retracted (the bottom goal changes
   *   back to its superstate). Done as a bounded loop, not `run -g`, which never returns when the
   *   substate persists. On the top state it is a single decision cycle. Pause cancels it.
   */
  private async handleSingleStep(request: DapRequest): Promise<void> {
    const agent = this.currentAgent;
    if (request.command === 'stepIn') {
      await this.runCmdline('run -p 1', agent);
    } else if (request.command === 'stepOut') {
      await this.stepOutOfSubstate(agent);
    } else {
      await this.runCmdline('run -d 1', agent);
    }
    this.isRunning = false;
    await this.refreshExecutionContext();
    this.sendResponse(request, {});
    this.sendStoppedEvent('step');
  }

  /** While running, Pause only asks the kernel to stop; `runUntilStopped` reports the stop. */
  private async handlePause(request: DapRequest<DapPauseArguments>): Promise<void> {
    this.stepOutCancelled = true;
    const agentName = await this.resolveAgentForThread(request.arguments?.threadId);
    this.currentAgent = agentName;
    if (this.isRunning) {
      await this.runCmdline('stop', agentName);
      this.sendResponse(request, {});
      return;
    }
    await this.refreshExecutionContext();
    this.sendResponse(request, {});
    this.sendStoppedEvent('pause');
  }

  private async handleEvaluate(request: DapRequest<DapEvaluateArguments>): Promise<void> {
    await this.ensureClient();
    const expression = request.arguments?.expression?.trim();
    if (!expression) {
      this.sendResponse(request, {
        result: '',
        variablesReference: 0,
      });
      return;
    }

    const evaluationContext = this.resolveEvaluateContext(request.arguments);
    const evaluateAgent = evaluationContext.agentName;

    const context = request.arguments?.context;
    if (context === 'watch') {
      const watchResult = await this.evaluateWatchExpressionSafely(expression, evaluationContext);
      this.sendResponse(request, {
        result: watchResult.result,
        variablesReference: watchResult.variablesReference,
      });
      return;
    }

    const commandLine =
      context === 'repl'
        ? expression
        : expression.startsWith('print ')
          ? this.applyPrintOptionsToCommand(expression)
          : this.buildPrintCommand(
              await this.resolveExpressionTarget(expression, evaluationContext)
            );

    const output = await this.runCmdline(commandLine, evaluateAgent, undefined, context === 'repl');
    this.sendResponse(request, {
      result: output,
      variablesReference: 0,
    });
  }

  /**
   * The debug toolbar's restart button. The kernel keeps running, so restarting the debug session
   * (disconnect + relaunch) would just drop the connection: map it to `init-soar` instead.
   */
  private async handleRestart(request: DapRequest): Promise<void> {
    this.stepOutCancelled = true;
    if (this.isRunning) {
      await this.runCmdline('stop', this.currentAgent);
    }
    const reinitialized = new Promise<boolean>(resolve => {
      const timer = setTimeout(() => resolve(false), 1500);
      this.reinitWaiters.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
    await this.runCmdline('init-soar', this.currentAgent);
    this.sendResponse(request, {});
    if (!(await reinitialized)) {
      // The kernel did not report the reinitialization (event unavailable): do it ourselves.
      await this.onAgentReinitialized();
    }
  }

  private handleDisconnect(request: DapRequest): void {
    this.unsubscribeCalls?.();
    if (this.phaseEventTimer) {
      clearTimeout(this.phaseEventTimer);
    }
    this.client?.disconnect();
    this.client = undefined;
    this.isRunning = false;
    this.clearSessionIdentityCaches();
    this.sendResponse(request, {});
    this.sendEvent('terminated');
  }

  private handleSetVariablesDepth(request: DapRequest<DapSetVariablesDepthArguments>): void {
    const rawDepth = request.arguments?.depth;
    if (typeof rawDepth !== 'number' || !Number.isFinite(rawDepth)) {
      this.sendErrorResponse(request, 'Invalid variables depth. Provide a finite number.');
      return;
    }

    this.printDepth = Math.max(0, Math.floor(rawDepth));

    this.sendResponse(request, {
      depth: this.printDepth,
    });

    const threadId = this.getOrCreateAgentThreadId(this.currentAgent);
    this.sendEvent('invalidated', {
      areas: ['variables'],
      threadId,
    });
  }

  private async runCmdline(
    line: string,
    agentOverride?: string,
    timeoutMs?: number,
    echo = false
  ): Promise<string> {
    await this.ensureClient();
    const targetAgent = agentOverride ?? this.currentAgent;
    const args: SmlArgument[] = [
      {
        param: 'agent',
        value: targetAgent,
      },
      {
        param: 'line',
        value: line,
      },
    ];

    // Runs typed in the Debug Console (`echo`) are not "own": their run-ends refresh the views.
    const ownRun = !echo && /^run\b/.test(line);
    if (ownRun) {
      this.ownRunDepth++;
    }
    let response;
    try {
      response = await this.client!.call('cmdline', args, {
        output: 'raw',
        timeoutMs,
      });
    } finally {
      if (ownRun) {
        this.ownRunDepth--;
      }
    }

    if (response.errorText) {
      throw new Error(response.errorText);
    }

    const text = response.result?.text ?? '';
    if (this.agentLog && (echo || ECHOED_COMMAND.test(line))) {
      this.agentLog.write(`\n${targetAgent} % ${line}\n${text}${text.endsWith('\n') ? '' : '\n'}`);
    }
    return text;
  }

  /**
   * Registers for the kernel's before-/after-phase events. The phase the agent is in (or about
   * to execute) is the one that last started, or the successor of the one that last finished.
   * `freshAgent`: spawned by us, so nothing has run yet and the first phase is input.
   */
  private async subscribeToPhaseEvents(freshAgent: boolean): Promise<void> {
    this.currentPhase = freshAgent ? 'input' : undefined;
    this.unsubscribeCalls = this.client!.onIncomingCall(message => {
      const printed = parsePrintEvent(message.rawXml);
      if (printed !== undefined) {
        this.agentLog?.write(printed);
        return;
      }
      if (/<arg param="eventid">after-agent-reinitialized</.test(message.rawXml)) {
        void this.onAgentReinitialized();
        return;
      }
      if (/<arg param="eventid">after-run-ends</.test(message.rawXml)) {
        this.onRunEnded();
        return;
      }
      const phase = parsePhaseEvent(message.rawXml);
      if (phase) {
        this.currentPhase = phase;
        this.schedulePhaseEvent();
      }
    });
    for (const phase of SOAR_PHASES) {
      const eventName = phase === 'decision' ? 'decide' : phase;
      for (const when of ['before', 'after']) {
        try {
          await this.client!.call('register_for_event', [
            { param: 'agent', value: this.currentAgent },
            { param: 'eventid', value: `${when}-${eventName}-phase` },
          ]);
        } catch (error: any) {
          this.outputChannel.appendLine(
            `[warn] phase event ${when}-${eventName}: ${error?.message}`
          );
        }
      }
    }
    if (this.agentLog) {
      try {
        await this.client!.call('register_for_event', [
          { param: 'agent', value: this.currentAgent },
          { param: 'eventid', value: 'print' },
        ]);
      } catch (error: any) {
        this.outputChannel.appendLine(`[warn] print event: ${error?.message}`);
      }
    }
    try {
      // Like the Java debugger's views, react to runs started by anyone else (another CLI, a
      // Java debugger, an MCP client): `after-run-ends` fires for every run, including steps.
      await this.client!.call('register_for_event', [
        { param: 'agent', value: this.currentAgent },
        { param: 'eventid', value: 'after-run-ends' },
      ]);
    } catch (error: any) {
      this.outputChannel.appendLine(`[warn] run-ends event: ${error?.message}`);
    }
    try {
      await this.client!.call('register_for_event', [
        { param: 'agent', value: this.currentAgent },
        { param: 'eventid', value: 'after-agent-reinitialized' },
      ]);
    } catch (error: any) {
      this.outputChannel.appendLine(`[warn] reinitialize event: ${error?.message}`);
    }
    this.sendEvent('soarPhaseChanged', { phase: this.currentPhase });
  }

  /**
   * `init-soar` (restart button, debug console, or any CLI) wipes working memory and resets the
   * agent to the start of the input phase without any phase event, so everything derived from
   * the old run is stale: goal stack, phase marker, working-memory views and their baselines.
   */
  /**
   * A run ended. Our own runs report themselves (`handleSingleStep`, `runUntilStopped`), so only
   * runs started by someone else (e.g. `step` in another CLI or the Java debugger) land here.
   * Coalesced: a long external run can end many short ones.
   */
  private onRunEnded(): void {
    if (this.ownRunDepth > 0) {
      return;
    }
    clearTimeout(this.externalRunTimer);
    this.externalRunTimer = setTimeout(() => {
      this.externalRunTimer = undefined;
      void this.onExternalRunEnded();
    }, 100);
  }

  private async onExternalRunEnded(): Promise<void> {
    if (this.ownRunDepth > 0) {
      return;
    }
    if (this.isRunning) {
      // Our own continue is in flight; its completion reports the stop.
      return;
    }
    try {
      await this.refreshExecutionContext();
    } catch (error: any) {
      this.outputChannel.appendLine(`[error] ${error?.message ?? String(error)}`);
      return;
    }
    this.sendStoppedEvent('step');
  }

  private async onAgentReinitialized(): Promise<void> {
    this.epoch++;
    this.currentPhase = 'input';
    for (const waiter of this.reinitWaiters.splice(0)) {
      waiter();
    }
    try {
      await this.refreshExecutionContext();
    } catch (error: any) {
      this.outputChannel.appendLine(`[error] ${error?.message ?? String(error)}`);
    }
    if (this.isRunning) {
      // Mid-run: the run's own completion reports the stop; just refresh the views.
      this.sendEvent('soarPhaseChanged', { phase: this.currentPhase });
      this.sendEvent('soarWorkingMemoryChanged', { reason: 'init' });
    } else {
      this.sendStoppedEvent('entry');
    }
  }

  /** Coalesces phase events: a long `run` fires thousands, the UI only needs ~10 updates/s. */
  private schedulePhaseEvent(): void {
    if (this.phaseEventTimer) {
      return;
    }
    this.phaseEventTimer = setTimeout(() => {
      this.phaseEventTimer = undefined;
      this.sendEvent('soarPhaseChanged', { phase: this.currentPhase });
    }, 100);
  }

  /** Raw SML XML of a structured-output `cmdline` call (carries `<wme>` elements). */
  private async runCmdlineStructuredXml(line: string, agentName: string): Promise<string> {
    await this.ensureClient();
    const response = await this.client!.call(
      'cmdline',
      [
        { param: 'agent', value: agentName },
        { param: 'line', value: line },
      ],
      { output: 'structured', timeoutMs: 15000 }
    );
    if (response.errorText) {
      throw new Error(response.errorText);
    }
    return response.rawXml;
  }

  /**
   * Working-memory snapshot for the graph views. With `lines` (user print commands) it runs
   * those; otherwise one `print --internal -d <depth>` per goal-stack state. `reveal` adds
   * deeper prints from identifiers the user clicked on.
   */
  private async collectWorkingMemory(
    args: DapWorkingMemoryArguments = {}
  ): Promise<WorkingMemorySnapshot> {
    await this.ensureClient();
    const agent = this.currentAgent;
    const states = [...(await this.getGoalStackForAgent(agent))];
    const clampDepth = (value: number | undefined, fallback: number) =>
      Number.isFinite(value) ? Math.min(100, Math.max(0, Math.floor(value!))) : fallback;

    const commands: string[] = [];
    let rootIds: string[] | undefined;
    if (args.lines && args.lines.length > 0) {
      commands.push(...args.lines.map(normalizePrintLine));
    } else {
      const depth = clampDepth(args.depth, 10);
      commands.push(...states.map(state => `print --internal -d ${depth} ${state}`));
    }
    const revealDepth = clampDepth(args.reveal?.depth, 3);
    for (const id of args.reveal?.ids ?? []) {
      if (/^[A-Za-z]+\d+$/.test(id)) {
        commands.push(`print --internal -d ${revealDepth} ${id}`);
      }
    }

    const lists = [];
    const lineLists = [];
    const lineCount = args.lines?.length ?? 0;
    for (const [index, command] of commands.entries()) {
      try {
        const parsed = parseWmesFromXml(await this.runCmdlineStructuredXml(command, agent));
        lists.push(parsed);
        if (index < lineCount) {
          lineLists.push(parsed);
        }
      } catch (error: any) {
        // e.g. `print <o>` while no operator is selected: an empty view, not a failure.
        this.outputChannel.appendLine(`[info] working memory "${command}": ${error?.message}`);
      }
    }
    const wmes = mergeWmes(...lists);
    if (lineCount > 0) {
      rootIds = findRootIds(mergeWmes(...lineLists));
    }
    return { agent, states, wmes, rootIds, stopSeq: this.stopSeq, epoch: this.epoch };
  }

  private async ensureClient(): Promise<void> {
    if (!this.client) {
      throw new Error(
        'Debug session is not connected to a Soar kernel. Start with a launch/attach request first.'
      );
    }
  }

  private async refreshExecutionContext(): Promise<void> {
    this.clearExecutionSnapshots();

    const agents = await this.getAgentList();
    if (agents.length === 0) {
      return;
    }

    this.currentAgent = this.pickCurrentAgent(agents);
    for (const agentName of agents) {
      this.getOrCreateAgentThreadId(agentName);
      await this.getGoalStackForAgent(agentName);
    }
  }

  private extractLinkIdentifier(
    stateText: string,
    linkName: 'input-link' | 'output-link'
  ): string | undefined {
    const pattern = new RegExp(`\\^${linkName}\\s+([^\\s)]+)`, 'i');
    const match = pattern.exec(stateText);
    if (!match || match.length < 2) {
      return undefined;
    }

    return match[1]?.trim();
  }

  private extractAttributeIdentifier(text: string, attributeName: string): string | undefined {
    const pattern = new RegExp(`\\^${attributeName}\\s+([^\\s)]+)`, 'i');
    const match = pattern.exec(text);
    if (!match || match.length < 2) {
      return undefined;
    }

    return match[1]?.trim();
  }

  private async evaluateWatchExpression(
    expression: string,
    context: EvaluateContext
  ): Promise<{ result: string; variablesReference: number }> {
    const watchTarget = await this.resolveWatchTarget(expression, context);
    if (this.looksLikeIdentifier(watchTarget)) {
      const reference = this.getOrCreateIdentifierReference(context.agentName, watchTarget);
      return {
        result: watchTarget,
        variablesReference: reference,
      };
    }

    const output = await this.runCmdline(this.buildPrintCommand(watchTarget), context.agentName);
    return {
      result: output.length > 0 ? output : '<empty>',
      variablesReference: 0,
    };
  }

  private async evaluateWatchExpressionSafely(
    expression: string,
    context: EvaluateContext
  ): Promise<{ result: string; variablesReference: number }> {
    try {
      return await this.evaluateWatchExpression(expression, context);
    } catch (firstError: any) {
      this.outputChannel.appendLine(
        `[warn] watch evaluation failed for "${expression}": ${
          firstError?.message ?? String(firstError)
        }; retrying once`
      );

      await this.delay(40);

      try {
        return await this.evaluateWatchExpression(expression, context);
      } catch (secondError: any) {
        const message = secondError?.message ?? String(secondError);
        this.outputChannel.appendLine(
          `[warn] watch evaluation retry failed for "${expression}": ${message}`
        );

        return {
          result: `<unavailable: ${message}>`,
          variablesReference: 0,
        };
      }
    }
  }

  private async resolveWatchTarget(expression: string, context: EvaluateContext): Promise<string> {
    const normalized = expression.trim().toLowerCase();
    if (normalized === 'state') {
      return context.stateId ?? '<s>';
    }

    if (normalized === 'input-link' || normalized === 'output-link') {
      const stateTarget = context.stateId ?? '<s>';
      const stateText = await this.runCmdline(
        this.buildPrintCommand(stateTarget),
        context.agentName
      );
      let linkId = this.extractLinkIdentifier(
        stateText,
        normalized as 'input-link' | 'output-link'
      );
      if (!linkId) {
        const ioId = this.extractAttributeIdentifier(stateText, 'io');
        if (ioId) {
          const ioText = await this.runCmdline(this.buildPrintCommand(ioId), context.agentName);
          linkId = this.extractLinkIdentifier(ioText, normalized as 'input-link' | 'output-link');
        }
      }

      if (linkId) {
        return linkId;
      }
    }

    return expression;
  }

  private async resolveExpressionTarget(
    expression: string,
    context: EvaluateContext
  ): Promise<string> {
    return await this.resolveWatchTarget(expression, context);
  }

  private async getAgentList(): Promise<readonly string[]> {
    await this.ensureClient();
    const response = await this.client!.call('get_agent_list', [], { output: 'structured' });
    if (response.errorText) {
      throw new Error(response.errorText);
    }

    const names = response.result?.names ?? [];
    if (names.length > 0) {
      return names;
    }

    const text = response.result?.text ?? '';
    if (!text.trim()) {
      return [];
    }

    return text
      .split(/[\r\n\s,]+/)
      .map(value => value.trim())
      .filter(value => value.length > 0);
  }

  private computeDeterministicId(identity: string): number {
    let hash = 2166136261;
    for (let index = 0; index < identity.length; index += 1) {
      hash ^= identity.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }

    const value = (hash >>> 0) & 0x7fffffff;
    return value === 0 ? 1 : value;
  }

  private parseWmes(output: string): ParsedWme[] {
    const wmes: ParsedWme[] = [];
    for (const rawLine of output.split(/\r?\n/)) {
      const lineMatch = rawLine.match(/^(\s*)\(([^\s]+)\s+\^([^\s]+)\s+(.+?)\)\s*$/);
      if (!lineMatch) {
        continue;
      }

      wmes.push({
        lhs: lineMatch[2],
        attribute: lineMatch[3],
        rhs: lineMatch[4],
      });
    }

    return wmes;
  }

  private async resolveVariablesForReference(
    context: VariableReferenceContext
  ): Promise<readonly DapVariable[]> {
    const variablesDepth = this.getVariablesDepth();

    if (context.kind === 'scope-wm') {
      return await this.listVariablesForTarget(context.agentName, context.stateId, variablesDepth);
    }

    if (context.kind === 'scope-operator') {
      return await this.listVariablesForTarget(context.agentName, '<o>', variablesDepth);
    }

    if (context.kind === 'scope-io') {
      return await this.listVariablesForTarget(context.agentName, 'I1', variablesDepth);
    }

    return await this.listVariablesForTarget(context.agentName, context.identifier, 1);
  }

  private async listVariablesForTarget(
    agentName: string,
    target: string | undefined,
    depth: number
  ): Promise<readonly DapVariable[]> {
    if (!target) {
      return [];
    }

    const command = `print ${target} -d ${depth} -t`;
    const output = await this.runCmdline(command, agentName);
    const parsedWmes = this.parseWmes(output);
    if (parsedWmes.length === 0) {
      return [];
    }

    const rootIdentifier = parsedWmes[0].lhs;
    const wmes = parsedWmes.filter(wme => wme.lhs === rootIdentifier);
    return wmes.map(wme => {
      const childReference = this.looksLikeIdentifier(wme.rhs)
        ? this.getOrCreateIdentifierReference(agentName, wme.rhs)
        : 0;
      return {
        name: `^${wme.attribute}`,
        value: wme.rhs,
        variablesReference: childReference,
      };
    });
  }

  private async resolveAgentForThread(threadId?: number): Promise<string> {
    if (threadId) {
      const mappedAgent = this.threadIdToAgent.get(threadId);
      if (mappedAgent) {
        return mappedAgent;
      }
    }

    const agents = await this.getAgentList();
    if (agents.length > 0) {
      return this.pickCurrentAgent(agents);
    }

    return this.currentAgent;
  }

  private async getGoalStackForAgent(agentName: string): Promise<readonly string[]> {
    const currentState = await this.resolveCurrentStateId(agentName);
    if (!currentState) {
      this.goalStacksByAgent.set(agentName, []);
      return [];
    }

    const chain: string[] = [];
    const visited = new Set<string>();
    let nextState: string | undefined = currentState;
    while (nextState && !visited.has(nextState)) {
      visited.add(nextState);
      chain.push(nextState);
      const snapshot = await this.getStateSnapshot(agentName, nextState);
      nextState = snapshot.superstateId;
    }

    const stack = chain.reverse();
    this.goalStacksByAgent.set(agentName, stack);
    return stack;
  }

  private async resolveCurrentStateId(agentName: string): Promise<string | undefined> {
    const output = await this.runCmdline(this.buildPrintCommand('<s>'), agentName);
    const firstWme = this.parseWmes(output)[0];
    return firstWme?.lhs;
  }

  private async getStateSnapshot(agentName: string, stateId: string): Promise<StateSnapshot> {
    const stateKey = this.buildStateKey(agentName, stateId);
    const cached = this.stateSnapshots.get(stateKey);
    if (cached) {
      return cached;
    }

    const output = await this.runCmdline(
      this.applyPrintOptionsToCommand(`print ${stateId} -d 1`),
      agentName
    );
    const wmes = this.parseWmes(output).filter(wme => wme.lhs === stateId);
    const snapshot: StateSnapshot = {
      stateId,
      superstateId: wmes.find(wme => wme.attribute === 'superstate')?.rhs,
      operatorId: wmes.find(wme => wme.attribute === 'operator')?.rhs,
    };

    this.stateSnapshots.set(stateKey, snapshot);
    return snapshot;
  }

  private buildStateKey(agentName: string, stateId: string): string {
    return `${agentName}::${stateId}`;
  }

  private getOrCreateAgentThreadId(agentName: string): number {
    const existing = this.agentThreadIds.get(agentName);
    if (existing !== undefined) {
      return existing;
    }

    const threadId = this.computeDeterministicId(`thread:${agentName}`);
    this.agentThreadIds.set(agentName, threadId);
    this.threadIdToAgent.set(threadId, agentName);
    return threadId;
  }

  private getOrCreateFrameId(agentName: string, stateId: string): number {
    const stateKey = this.buildStateKey(agentName, stateId);
    const existing = this.stateFrameIds.get(stateKey);
    if (existing !== undefined) {
      return existing;
    }

    const frameId = this.computeDeterministicId(`frame:${stateKey}`);
    this.stateFrameIds.set(stateKey, frameId);
    this.frameIdToState.set(frameId, { agentName, stateId });
    return frameId;
  }

  private getOrCreateVariablesReference(
    objectKey: string,
    context: VariableReferenceContext
  ): number {
    const existing = this.variableRefByObjectKey.get(objectKey);
    if (existing !== undefined) {
      return existing;
    }

    const reference = this.nextVariablesReference;
    this.nextVariablesReference += 1;
    this.variableRefByObjectKey.set(objectKey, reference);
    this.variableContextByRef.set(reference, context);
    return reference;
  }

  private getOrCreateIdentifierReference(agentName: string, identifier: string): number {
    return this.getOrCreateVariablesReference(`id:${agentName}:${identifier}`, {
      kind: 'identifier',
      agentName,
      identifier,
    });
  }

  private looksLikeIdentifier(value: string): boolean {
    return /^[A-Z][A-Z0-9_-]*$/.test(value.trim());
  }

  private pickCurrentAgent(agents: readonly string[]): string {
    if (agents.includes(this.currentAgent)) {
      return this.currentAgent;
    }

    return agents[0];
  }

  private resolveEvaluateContext(args: DapEvaluateArguments | undefined): EvaluateContext {
    if (args?.frameId) {
      const frame = this.frameIdToState.get(args.frameId);
      if (frame) {
        return {
          agentName: frame.agentName,
          stateId: frame.stateId,
        };
      }
    }

    return {
      agentName: this.currentAgent,
    };
  }

  private clearSessionIdentityCaches(): void {
    this.agentThreadIds.clear();
    this.threadIdToAgent.clear();
    this.stateFrameIds.clear();
    this.frameIdToState.clear();
    this.variableRefByObjectKey.clear();
    this.variableContextByRef.clear();
    this.clearExecutionSnapshots();
    this.nextVariablesReference = MIN_VARIABLE_REFERENCE;
  }

  private clearExecutionSnapshots(): void {
    this.stateSnapshots.clear();
    this.goalStacksByAgent.clear();
  }

  private sendStoppedEvent(reason: 'entry' | 'step' | 'pause'): void {
    this.stopSeq++;
    const threadId = this.getOrCreateAgentThreadId(this.currentAgent);
    this.sendEvent('stopped', {
      reason,
      threadId,
      allThreadsStopped: true,
      preserveFocusHint: false,
    });

    this.sendEvent('invalidated', {
      areas: ['all'],
      threadId,
    });
    this.sendEvent('soarPhaseChanged', { phase: this.currentPhase });
    this.sendEvent('soarWorkingMemoryChanged', { reason });
  }

  private async delay(milliseconds: number): Promise<void> {
    await new Promise<void>(resolve => {
      setTimeout(resolve, milliseconds);
    });
  }

  private getVariablesDepth(): number {
    return Math.max(0, this.printDepth);
  }

  private buildPrintCommand(target: string): string {
    return this.applyPrintOptionsToCommand(`print ${target}`);
  }

  private applyPrintOptionsToCommand(command: string): string {
    let result = command.trim();

    if (this.printDepth >= 0 && !/\s-d\s+\d+(\s|$)/.test(result)) {
      result = `${result} -d ${this.printDepth}`;
    }

    if (this.printTree && !/\s-t(\s|$)/.test(result)) {
      result = `${result} -t`;
    }

    return result;
  }

  private sendResponse<TBody>(request: DapRequest, body: TBody): void {
    const response: DapResponse<TBody> = {
      seq: this.outgoingSeq++,
      type: 'response',
      requestSeq: request.seq,
      command: request.command,
      success: true,
      body,
    };
    const wireResponse: Record<string, unknown> = { ...response };
    wireResponse['request_seq'] = response.requestSeq;
    this.emitter.fire(wireResponse as unknown as vscode.DebugProtocolMessage);
  }

  private sendErrorResponse(request: DapRequest, message: string): void {
    const response: DapResponse = {
      seq: this.outgoingSeq++,
      type: 'response',
      requestSeq: request.seq,
      command: request.command,
      success: false,
      message,
    };
    const wireResponse: Record<string, unknown> = { ...response };
    wireResponse['request_seq'] = response.requestSeq;
    this.emitter.fire(wireResponse as unknown as vscode.DebugProtocolMessage);
  }

  private sendEvent<TBody>(event: string, body?: TBody): void {
    const payload: DapEvent<TBody> = {
      seq: this.outgoingSeq++,
      type: 'event',
      event,
      body,
    };

    this.emitter.fire(payload as unknown as vscode.DebugProtocolMessage);
  }
}

export class SoarSmlDebugAdapterDescriptorFactory implements vscode.DebugAdapterDescriptorFactory {
  public createDebugAdapterDescriptor(): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
    return new vscode.DebugAdapterInlineImplementation(new SoarSmlDebugAdapter());
  }
}

/**
 * Returns the loader script of the active project. Meant for launch.json:
 * `"sourceFile": "${command:soar.activeProjectLoader}"`.
 */
export const ACTIVE_PROJECT_LOADER_COMMAND = 'soar.activeProjectLoader';

export class SoarSmlDebugConfigurationProvider
  implements vscode.DebugConfigurationProvider, vscode.Disposable
{
  private readonly processes = new Map<string, SoarProcessHandle>();
  private readonly sessionListener: vscode.Disposable;

  constructor() {
    this.sessionListener = vscode.debug.onDidTerminateDebugSession(session => {
      const id = session.configuration?.soarProcessId as string | undefined;
      if (id) {
        this.processes.get(id)?.dispose();
        this.processes.delete(id);
        agentLogs.delete(id);
      }
    });
  }

  public dispose(): void {
    this.sessionListener.dispose();
    for (const handle of this.processes.values()) {
      handle.dispose();
    }
    this.processes.clear();
  }

  /** Executable configured for the current OS (`soar-dev-tools.executablePath.{macos,linux,windows}`). */
  public static getConfiguredExecutable(): string {
    const suffix = platformSettingSuffix(process.platform);
    return vscode.workspace
      .getConfiguration('soar-dev-tools')
      .get<string>(`executablePath.${suffix}`, '')
      .trim();
  }

  /** `print` commands opened as working memory graphs (`soar-dev-tools.workingMemory.defaultViews`). */
  public static getDefaultViews(): string[] {
    return vscode.workspace
      .getConfiguration('soar-dev-tools')
      .get<string[]>('workingMemory.defaultViews', []);
  }

  /** Summarizes the CLI's `source` result: "Total: N productions sourced." or a warning. */
  private reportSourcing(log: AgentLog, startupOutput: string): void {
    const total = /Total:\s*(\d+)\s+productions sourced/.exec(startupOutput);
    if (!total) {
      log.writeInfo(
        'WARNING: no "Total: N productions sourced" line in the startup output - sourcing may have failed.'
      );
    } else if (total[1] === '0') {
      log.writeInfo('WARNING: 0 productions sourced.');
    }
    const problems = startupOutput
      .split(/\r?\n/)
      .filter(line => /\b(error|ignoring|failed|could not)\b/i.test(line)).length;
    if (problems > 0) {
      log.writeInfo(`WARNING: ${problems} startup line(s) mention errors; see above.`);
    }
  }

  /**
   * Runs before VS Code expands `${...}`, so it only fills in what is missing. F5 without a
   * launch.json starts the active project if a Soar executable is configured, else it connects.
   */
  public resolveDebugConfiguration(
    _folder: vscode.WorkspaceFolder | undefined,
    config: vscode.DebugConfiguration
  ): vscode.DebugConfiguration {
    if (
      !config.request &&
      !config.name &&
      SoarSmlDebugConfigurationProvider.getConfiguredExecutable()
    ) {
      return {
        type: 'soar-sml',
        request: 'launch',
        name: 'Soar: Start Active Project',
        sourceFile: `\${command:${ACTIVE_PROJECT_LOADER_COMMAND}}`,
        workingMemoryViews: SoarSmlDebugConfigurationProvider.getDefaultViews(),
      };
    }
    return {
      ...config,
      type: 'soar-sml',
      request: config.request ?? 'launch',
      name: config.name ?? 'Soar SML Debug',
    };
  }

  /** Runs after `${workspaceFolder}`, `${command:...}` etc. are expanded: paths are usable here. */
  public async resolveDebugConfigurationWithSubstitutedVariables(
    _folder: vscode.WorkspaceFolder | undefined,
    config: vscode.DebugConfiguration
  ): Promise<vscode.DebugConfiguration | undefined> {
    const requestedPort = typeof config.port === 'number' ? config.port : undefined;
    let port = requestedPort ?? DEFAULT_SOAR_PORT;
    let host = typeof config.host === 'string' ? config.host : '127.0.0.1';
    let soarProcessId: string | undefined;

    // Spawn mode: `sourceFile` present -> start the local Soar installation ourselves.
    if (typeof config.sourceFile === 'string' && config.sourceFile.length > 0) {
      const executable =
        typeof config.soarExecutable === 'string' && config.soarExecutable
          ? config.soarExecutable
          : SoarSmlDebugConfigurationProvider.getConfiguredExecutable();
      if (!executable) {
        const suffix = platformSettingSuffix(process.platform);
        vscode.window.showErrorMessage(
          `Soar executable not configured. Set "soar-dev-tools.executablePath.${suffix}" in settings.`
        );
        return undefined;
      }
      const processId = `${Date.now()}-${requestedPort ?? 'auto'}`;
      const log = new AgentLog();
      agentLogs.set(processId, log);
      let startupDone = false;
      log.writeInfo(`${executable} -s ${config.sourceFile}`);
      try {
        port = await chooseSoarPort(requestedPort);
        const handle = await launchSoarProcess({
          executable,
          sourceFile: config.sourceFile,
          port,
          listen: typeof config.listen === 'boolean' ? config.listen : true,
          extraArgs: Array.isArray(config.soarArgs)
            ? config.soarArgs.filter((a: unknown): a is string => typeof a === 'string')
            : undefined,
          cwd: typeof config.cwd === 'string' ? config.cwd : undefined,
          // The CLI's stdout is a pipe, so libc buffers it and agent traces would show up late or
          // never. stdout is only mirrored while starting up (the prompt flush completes it); after
          // that the adapter streams the kernel's `print` events over SML instead.
          onOutput: (text, stream) => {
            if (stream === 'stderr' || !startupDone) {
              log.write(text, stream);
            }
          },
        });
        startupDone = true;
        this.reportSourcing(log, handle.startupOutput);
        handle.child.once('exit', code => log.writeInfo(`Soar exited (code ${code})`));
        soarProcessId = processId;
        this.processes.set(processId, handle);
        host = '127.0.0.1';
      } catch (error: any) {
        log.writeInfo(`failed to start: ${error?.message ?? String(error)}`);
        agentLogs.delete(processId);
        vscode.window.showErrorMessage(`Failed to start Soar: ${error?.message ?? String(error)}`);
        return undefined;
      }
    }

    const resolved: SmlDebugConfiguration = {
      type: 'soar-sml',
      name: config.name ?? 'Soar SML Debug',
      request: (config.request as 'launch' | 'attach' | undefined) ?? 'launch',
      host,
      port,
      agent: typeof config.agent === 'string' ? config.agent : 'soar',
      stopOnEntry: true,
      printDepth:
        typeof config.printDepth === 'number' && Number.isFinite(config.printDepth)
          ? Math.max(0, Math.floor(config.printDepth))
          : 2,
      printTree: typeof config.printTree === 'boolean' ? config.printTree : true,
      cwd: typeof config.cwd === 'string' ? config.cwd : undefined,
      soarProcessId,
      workingMemoryDepth:
        typeof config.workingMemoryDepth === 'number' ? config.workingMemoryDepth : 10,
      workingMemoryViews: Array.isArray(config.workingMemoryViews)
        ? config.workingMemoryViews.filter((v: unknown): v is string => typeof v === 'string')
        : [],
    };

    return resolved;
  }
}
