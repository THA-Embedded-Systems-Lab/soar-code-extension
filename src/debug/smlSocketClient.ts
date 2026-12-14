import * as net from 'net';

export type SmlDocType = 'call' | 'response' | 'notify';

export interface SmlArgument {
  readonly param: string;
  readonly value: string;
  readonly type?: string;
}

export interface SmlResult {
  readonly output: 'raw' | 'structured' | string;
  readonly text: string;
  readonly names: readonly string[];
}

export interface SmlMessage {
  readonly doctype: SmlDocType;
  readonly id?: string;
  readonly ack?: string;
  readonly result?: SmlResult;
  readonly errorText?: string;
  readonly rawXml: string;
}

export interface SmlCallOptions {
  readonly output?: 'raw' | 'structured';
  /** Reply timeout in ms; 0 waits indefinitely (for a blocking `run`). Default 5000. */
  readonly timeoutMs?: number;
}

export interface SmlClientConfig {
  readonly host: string;
  readonly port: number;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;
const DEFAULT_REQUEST_TIMEOUT_MS = 5000;

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function encodeXmlEntities(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseAttributes(tagContents: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const attributeRegex = /([\w-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;

  while ((match = attributeRegex.exec(tagContents)) !== null) {
    attributes[match[1]] = decodeXmlEntities(match[2]);
  }

  return attributes;
}

function extractTag(xml: string, tagName: string): { attrs: string; body: string } | undefined {
  const regex = new RegExp(`<${tagName}\\b([^>]*)>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = xml.match(regex);
  if (!match) {
    return undefined;
  }
  return {
    attrs: match[1] ?? '',
    body: match[2] ?? '',
  };
}

function stripTags(xml: string): string {
  return xml.replace(/<[^>]+>/g, '');
}

function findTagAttrs(xml: string, tagName: string): string[] {
  const regex = new RegExp(`<${tagName}\\b([^>]*)\\/?>`, 'gi');
  const attrsList: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    attrsList.push(match[1] ?? '');
  }
  return attrsList;
}

// Extracts identifiers mentioned in a <result> body. Two shapes are seen in
// practice: a flat list of <name>...</name> elements (e.g. get_agent_list),
// and structured `print` output, which nests <id id="S1"> elements containing
// <wme ... valtype="id" value="E1" /> children for every identifier-valued WME.
function extractNames(body: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const push = (value: string | undefined): void => {
    if (value && !seen.has(value)) {
      seen.add(value);
      names.push(value);
    }
  };

  const nameRegex = /<name\b[^>]*>([\s\S]*?)<\/name>/gi;
  let nameMatch: RegExpExecArray | null;
  while ((nameMatch = nameRegex.exec(body)) !== null) {
    push(decodeXmlEntities(stripTags(nameMatch[1] ?? '')).trim() || undefined);
  }

  for (const attrs of findTagAttrs(body, 'id')) {
    push(parseAttributes(attrs).id);
  }

  for (const attrs of findTagAttrs(body, 'wme')) {
    const wmeAttrs = parseAttributes(attrs);
    if (wmeAttrs.valtype === 'id') {
      push(wmeAttrs.value);
    }
  }

  return names;
}

function parseSmlMessage(xml: string): SmlMessage {
  const rootMatch = xml.match(/<sml\b([^>]*)>/i);
  if (!rootMatch) {
    throw new Error(`Invalid SML message (missing <sml>): ${xml}`);
  }

  const rootAttributes = parseAttributes(rootMatch[1] ?? '');
  const doctype = rootAttributes.doctype as SmlDocType | undefined;
  if (doctype !== 'call' && doctype !== 'response' && doctype !== 'notify') {
    throw new Error(`Invalid SML doctype '${String(rootAttributes.doctype)}'`);
  }

  const resultTag = extractTag(xml, 'result');
  const errorTag = extractTag(xml, 'error');

  let result: SmlResult | undefined;
  if (resultTag) {
    const resultAttributes = parseAttributes(resultTag.attrs);
    const output = resultAttributes.output ?? 'raw';

    result = {
      output,
      text: decodeXmlEntities(stripTags(resultTag.body)).trim(),
      names: extractNames(resultTag.body),
    };
  }

  const errorText = errorTag ? decodeXmlEntities(stripTags(errorTag.body)).trim() : undefined;

  return {
    doctype,
    id: rootAttributes.id,
    ack: rootAttributes.ack,
    result,
    errorText,
    rawXml: xml,
  };
}

interface PendingCall {
  readonly resolve: (value: SmlMessage) => void;
  readonly reject: (reason: unknown) => void;
  readonly timeout: NodeJS.Timeout | undefined;
}

export class SmlSocketClient {
  private readonly config: SmlClientConfig;
  private socket: net.Socket | undefined;
  private receiveBuffer: Buffer = Buffer.alloc(0);
  private nextRequestId = 1;
  private pendingCalls = new Map<string, PendingCall>();
  private readonly callListeners = new Set<(message: SmlMessage) => void>();

  public constructor(config: SmlClientConfig) {
    this.config = config;
  }

  public async connect(): Promise<void> {
    if (this.socket) {
      return;
    }

    this.socket = await new Promise<net.Socket>((resolve, reject) => {
      const socket = net.createConnection(
        {
          host: this.config.host,
          port: this.config.port,
        },
        () => resolve(socket)
      );

      const connectTimeout = setTimeout(() => {
        socket.destroy(new Error('Timed out connecting to SML socket'));
      }, DEFAULT_CONNECT_TIMEOUT_MS);

      socket.once('connect', () => {
        clearTimeout(connectTimeout);
      });

      socket.once('error', () => {
        clearTimeout(connectTimeout);
      });
      socket.once('error', reject);
    });

    this.socket.on('data', (chunk: string | Buffer) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      this.receiveBuffer = Buffer.concat([this.receiveBuffer, bytes]);
      this.processIncomingFrames();
    });

    this.socket.on('error', err => {
      this.failAllPending(err);
    });

    this.socket.on('close', () => {
      this.failAllPending(new Error('SML socket closed'));
      this.socket = undefined;
      this.receiveBuffer = Buffer.alloc(0);
    });
  }

  /** False before connect() and once the socket closed (e.g. the kernel exited). */
  public isConnected(): boolean {
    return this.socket !== undefined && !this.socket.destroyed;
  }

  /** Subscribe to kernel-initiated calls (registered events, e.g. `after-propose-phase`). */
  public onIncomingCall(listener: (message: SmlMessage) => void): () => void {
    this.callListeners.add(listener);
    return () => this.callListeners.delete(listener);
  }

  public disconnect(): void {
    this.socket?.destroy();
    this.socket = undefined;
    this.receiveBuffer = Buffer.alloc(0);
  }

  public async call(
    commandName: string,
    args: readonly SmlArgument[] = [],
    options: SmlCallOptions = {}
  ): Promise<SmlMessage> {
    if (!this.socket) {
      throw new Error('SML client is not connected');
    }

    const requestId = String(this.nextRequestId++);
    const xml = this.buildCallXml(requestId, commandName, args, options.output);
    this.sendFramedXml(xml);

    const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    return await new Promise<SmlMessage>((resolve, reject) => {
      const timeout =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pendingCalls.delete(requestId);
              reject(new Error(`Timed out waiting for SML ack=${requestId}`));
            }, timeoutMs)
          : undefined;

      this.pendingCalls.set(requestId, {
        resolve,
        reject,
        timeout,
      });
    });
  }

  private buildCallXml(
    requestId: string,
    commandName: string,
    args: readonly SmlArgument[],
    output?: 'raw' | 'structured'
  ): string {
    const outputAttr = output ? ` output="${output}"` : '';
    const argXml = args
      .map(arg => {
        const typeAttr = arg.type ? ` type="${encodeXmlEntities(arg.type)}"` : '';
        return `<arg param="${encodeXmlEntities(arg.param)}"${typeAttr}>${encodeXmlEntities(
          arg.value
        )}</arg>`;
      })
      .join('');

    return `<sml doctype="call" id="${requestId}" smlversion="0.0.0"><command name="${encodeXmlEntities(
      commandName
    )}"${outputAttr}>${argXml}</command></sml>`;
  }

  private buildResponseXml(ackId: string): string {
    const responseId = String(this.nextRequestId++);
    return `<sml doctype="response" id="${responseId}" ack="${encodeXmlEntities(
      ackId
    )}" smlversion="0.0.0"></sml>`;
  }

  private sendFramedXml(xml: string): void {
    if (!this.socket) {
      throw new Error('SML client is not connected');
    }

    const payload = Buffer.from(xml, 'utf8');
    const lengthPrefix = Buffer.alloc(4);
    lengthPrefix.writeUInt32BE(payload.length, 0);
    this.socket.write(Buffer.concat([lengthPrefix, payload]));
  }

  private processIncomingFrames(): void {
    while (this.receiveBuffer.length >= 4) {
      const payloadLength = this.receiveBuffer.readUInt32BE(0);
      if (this.receiveBuffer.length < payloadLength + 4) {
        return;
      }

      const payload = this.receiveBuffer.subarray(4, payloadLength + 4);
      this.receiveBuffer = this.receiveBuffer.subarray(payloadLength + 4);

      const xml = payload.toString('utf8');
      const message = parseSmlMessage(xml);
      this.handleIncomingMessage(message);
    }
  }

  private handleIncomingMessage(message: SmlMessage): void {
    if (message.doctype === 'response' && message.ack) {
      const pending = this.pendingCalls.get(message.ack);
      if (!pending) {
        return;
      }

      clearTimeout(pending.timeout);
      this.pendingCalls.delete(message.ack);
      pending.resolve(message);
      return;
    }

    if (message.doctype === 'call' && message.id) {
      for (const listener of this.callListeners) {
        try {
          listener(message);
        } catch {
          // a faulty listener must not break the protocol reply below
        }
      }
      const emptyResponse = this.buildResponseXml(message.id);
      this.sendFramedXml(emptyResponse);
    }
  }

  private failAllPending(error: Error): void {
    for (const [requestId, pending] of this.pendingCalls.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
      this.pendingCalls.delete(requestId);
    }
  }
}
