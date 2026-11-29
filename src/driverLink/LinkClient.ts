import {Listener, TypedEmitter} from '../connection/emitter';
import type {UdpTransport} from '../connection/transport';
import type {HelloThrottle, LocosBody, ShareSettings} from './declarations';
import {stateKey} from './declarations';
import {
  CAPABILITIES_V1,
  decodeDatagram,
  encodeDatagrams,
  Envelope,
  hasCapability,
  initialSeq,
  intersectCapabilities,
  LineChoice,
  LINK_DEFAULTS,
  LINK_LIMITS,
  LinkEncodeError,
  LinkMessage,
  LocoState,
  MessageBody,
  OutgoingMessage,
  PROTOCOL_MAJOR,
  Reassembler,
  ResendQueue,
  SeenSequences,
} from './protocol';
import {decodeUtf8, encodeUtf8} from './utf8';

// The driver link client (docs/driver-link.md): one UDP socket to Lever,
// separate from the central unit's. It only sends declarations and shows
// what Lever sends; nothing in driving waits for it or calls it.

export type LinkState =
  // Link off, no IP, or no device id.
  | 'off'
  // Socket open, no welcome yet (or not for a long time): hello with backoff.
  | 'trying'
  | 'connected'
  // Connected, but nothing heard for staleAfterS: Lever's data is old.
  | 'stale'
  // Lever speaks another major version.
  | 'versionMismatch'
  // Lever refused this phone (notAllowed, tooManyClients).
  | 'refused';

export type LinkStatus = {
  state: LinkState;
  // Why nothing answers ('socket': the socket could not be opened).
  reason?: 'socket' | 'notAllowed' | 'tooManyClients';
  // On versionMismatch: which side needs updating.
  update?: 'throttle' | 'lever';
  lever?: {instanceId: string; appVersion: string};
  project?: {id: string; name: string};
  // Lever's protocol version.
  version?: [number, number];
  // The capabilities both sides support.
  capabilities: string[];
  sessionId?: string;
  centralUnit?: 'connected' | 'interrupted' | 'lost';
  // Last valid datagram from Lever (ms).
  lastHeardAt?: number;
};

export type LinkConfig = {
  host: string;
  port: number;
  deviceId: string;
  driverName: string;
  appVersion: string;
  share: ShareSettings;
  helloIntervalS: number;
  staleAfterS: number;
  retryMinS: number;
  retryMaxS: number;
  stateRatePerS: number;
  maxDatagramBytes?: number;
};

// What the phone declares now (src/driverLink/declarations.ts).
export type Declarations = {
  throttles: HelloThrottle[];
  locos: LocosBody;
  locosDigest: string;
  states: LocoState[];
};

type Body<K extends LinkMessage['type']> = MessageBody<K>;

export type LinkEvents = {
  status: LinkStatus;
  // Lever's memory was reset (new session or project), or the link was
  // lost or stopped: everything shown from Lever must be cleared.
  reset: undefined;
  lines: Body<'lines'>;
  strip: Body<'strip'>;
  lineStatus: Body<'lineStatus'>;
  driverView: Body<'driverView'>;
  notice: Body<'notice'> & {receivedAt: number};
  // Raw traffic, only while logging is on.
  log: {direction: 'in' | 'out' | 'info'; text: string};
};

// How often silence is checked. Sends nothing by itself.
export const LINK_CHECK_INTERVAL_MS = 1000;
// Silence after which a stale link counts as lost: Lever's data is cleared
// and the strip shows "no answer". At least the longest retry interval.
export const lostAfterMs = (config: LinkConfig): number =>
  Math.max(config.retryMaxS, config.staleAfterS * 5) * 1000;

const EMPTY_DECLARATIONS: Declarations = {
  throttles: [],
  locos: {locos: [], consists: []},
  locosDigest: '',
  states: [],
};

const MAX_STATES_PER_MESSAGE = 32;

export class LinkClient {
  private readonly events = new TypedEmitter<LinkEvents>();
  private config: LinkConfig | null = null;
  private transport: UdpTransport | null = null;
  // Incremented whenever a socket is abandoned; late callbacks are ignored.
  private generation = 0;
  private suspended = false;
  private logging = false;

  private status: LinkStatus = {state: 'off', capabilities: []};
  private seq = 0;
  // Lever's session id last seen; echoed in every envelope.
  private sessionId: string | undefined;
  private backoffMs = 0;
  private linesVersion: string | undefined;
  private locosDigestSeen: string | undefined;
  private declarations: Declarations = EMPTY_DECLARATIONS;
  private lastThrottlesKey = '';
  // Per address: the last state sent and when.
  private readonly sentStates = new Map<number, {key: string; at: number}>();

  private readonly seen = new SeenSequences();
  private reassembler = new Reassembler();
  private readonly resends = new ResendQueue<string[]>();

  private helloTimer: ReturnType<typeof setTimeout> | null = null;
  private checkTimer: ReturnType<typeof setInterval> | null = null;
  private resendTimer: ReturnType<typeof setTimeout> | null = null;
  private stateTimer: ReturnType<typeof setTimeout> | null = null;
  private reopenTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly createTransport: () => UdpTransport,
    private readonly now: () => number = Date.now,
  ) {}

  on<K extends keyof LinkEvents>(
    event: K,
    listener: Listener<LinkEvents[K]>,
  ): () => void {
    return this.events.on(event, listener);
  }

  getStatus(): LinkStatus {
    return this.status;
  }

  setLogging(enabled: boolean): void {
    this.logging = enabled;
  }

  // Starts, restarts or stops the link for a configuration (null: off). The
  // socket is reopened only when the address, port or device id change.
  configure(config: LinkConfig | null): void {
    const previous = this.config;
    const usable =
      config !== null && config.host.trim() !== '' && config.deviceId !== '';
    if (!usable) {
      // The old configuration is still in place, so bye goes out.
      this.shutDown(true);
      this.config = null;
      return;
    }
    const sameSocket =
      previous !== null &&
      previous.host === config.host &&
      previous.port === config.port &&
      previous.deviceId === config.deviceId;
    if (!sameSocket) {
      this.shutDown(true);
      this.config = config;
      if (!this.suspended) {
        this.open();
      }
      return;
    }
    this.config = config;
    if (this.transport !== null) {
      // Share flags, names or timings changed: say so at once.
      this.sendHello();
      if (config.share.locoInfo && !previous.share.locoInfo) {
        this.sendLocos();
      }
      if (
        (config.share.locoState && !previous.share.locoState) ||
        config.share.functions !== previous.share.functions
      ) {
        this.sentStates.clear();
        this.flushStates();
      }
      this.scheduleHello();
    }
  }

  // The app went to the background: say bye and close the socket.
  suspend(): void {
    this.suspended = true;
    this.shutDown(false);
  }

  // Back in the foreground: open again.
  resume(): void {
    if (!this.suspended) {
      return;
    }
    this.suspended = false;
    if (this.config !== null) {
      this.open();
    }
  }

  dispose(): void {
    this.shutDown(true);
    this.events.removeAll();
  }

  // The current declarations. Sent as they change: a new throttle set at
  // once (hello), new figures when their digest changes, loco states at
  // most stateRatePerS per loco, always the latest.
  declare(declarations: Declarations): void {
    const previous = this.declarations;
    this.declarations = declarations;
    if (!this.isLive()) {
      return;
    }
    const throttlesKey = JSON.stringify(declarations.throttles);
    if (throttlesKey !== this.lastThrottlesKey) {
      this.sendHello();
      this.scheduleHello();
    }
    if (declarations.locosDigest !== previous.locosDigest) {
      this.sendLocos();
    }
    this.flushStates();
  }

  // The driver picked or cleared a line (reliable; contract 5.2).
  // Queued while not connected and sent once Lever welcomes the phone; when
  // the link is off, the next hello carries the choice instead.
  setLine(address: number, choice: LineChoice | null): void {
    if (this.transport === null) {
      return;
    }
    const body =
      choice === null
        ? {address, lineId: null}
        : {address, lineId: choice.lineId, directionId: choice.directionId};
    const seq = this.nextSeq();
    const datagrams = this.encode({type: 'setLine', body}, seq, true);
    if (datagrams.length === 0) {
      return;
    }
    // A newer choice for the same loco replaces an unacknowledged one.
    this.resends.add(seq, `setLine:${address}`, datagrams, this.now());
    if (this.isLive() && this.can('lineChoice')) {
      this.sendDatagrams(datagrams);
    }
    this.scheduleResend();
  }

  // --- Lifecycle ------------------------------------------------------------

  private open(): void {
    const config = this.config;
    if (config === null) {
      return;
    }
    const generation = ++this.generation;
    const transport = this.createTransport();
    // The clock (contract 5.2), but never below a seq already used: a quick
    // background round trip must not repeat one Lever has seen.
    this.seq = Math.max(this.seq, initialSeq(this.now()));
    this.backoffMs = config.retryMinS * 1000;
    this.setStatus({state: 'trying', capabilities: []});
    transport
      .open(config.host, config.port, {
        onMessage: (data) => {
          if (generation === this.generation) {
            this.receive(data);
          }
        },
        onError: (message) => {
          if (generation === this.generation) {
            this.log('info', `Socket error: ${message}`);
          }
        },
      })
      .then(() => {
        if (generation !== this.generation) {
          transport.close();
          return;
        }
        this.transport = transport;
        this.sendHello();
        this.scheduleHello();
        this.checkTimer = setInterval(() => {
          this.checkSilence();
        }, LINK_CHECK_INTERVAL_MS);
      })
      .catch((error: unknown) => {
        if (generation !== this.generation) {
          return;
        }
        this.log('info', `Could not open link socket: ${String(error)}`);
        this.setStatus({state: 'trying', reason: 'socket', capabilities: []});
        this.reopenTimer = setTimeout(() => {
          this.reopenTimer = null;
          if (generation === this.generation) {
            this.generation++;
            this.open();
          }
        }, this.nextBackoff());
      });
  }

  // Closes the socket (bye first, best effort) and stops every timer. With
  // `reset`, everything shown from Lever is cleared and the status is off.
  private shutDown(reset: boolean): void {
    // Nothing to clear if the link never ran.
    const wasRunning = this.transport !== null || this.status.state !== 'off';
    this.generation++;
    for (const name of [
      'helloTimer',
      'resendTimer',
      'stateTimer',
      'reopenTimer',
    ] as const) {
      const timer = this[name];
      if (timer !== null) {
        clearTimeout(timer);
        this[name] = null;
      }
    }
    if (this.checkTimer !== null) {
      clearInterval(this.checkTimer);
      this.checkTimer = null;
    }
    if (this.transport !== null) {
      this.send({type: 'bye', body: {}});
      this.transport.close();
      this.transport = null;
    }
    this.reassembler = new Reassembler();
    this.sentStates.clear();
    this.lastThrottlesKey = '';
    if (reset) {
      this.resends.clear();
      this.sessionId = undefined;
      this.linesVersion = undefined;
      this.locosDigestSeen = undefined;
      if (wasRunning) {
        this.events.emit('reset', undefined);
      }
    }
    this.setStatus({state: 'off', capabilities: []});
  }

  // --- Hello, lease and silence --------------------------------------------

  private isLive(): boolean {
    return (
      this.transport !== null &&
      (this.status.state === 'connected' || this.status.state === 'stale')
    );
  }

  private can(capability: Parameters<typeof hasCapability>[1]): boolean {
    return hasCapability(this.status.capabilities, capability);
  }

  private nextBackoff(): number {
    const config = this.config;
    const delay = this.backoffMs;
    if (config !== null) {
      this.backoffMs = Math.min(delay * 2, config.retryMaxS * 1000);
    }
    return delay;
  }

  // Connected: every helloIntervalS (the lease). Otherwise with backoff;
  // after a refusal or a version mismatch at the longest interval.
  private scheduleHello(): void {
    const config = this.config;
    if (config === null || this.transport === null) {
      return;
    }
    if (this.helloTimer !== null) {
      clearTimeout(this.helloTimer);
    }
    const {state} = this.status;
    const delay =
      state === 'connected'
        ? config.helloIntervalS * 1000
        : state === 'refused' || state === 'versionMismatch'
          ? config.retryMaxS * 1000
          : this.nextBackoff();
    this.helloTimer = setTimeout(() => {
      this.helloTimer = null;
      this.sendHello();
      this.scheduleHello();
    }, delay);
  }

  private sendHello(): void {
    const config = this.config;
    if (config === null || this.transport === null) {
      return;
    }
    const {throttles, locosDigest} = this.declarations;
    this.lastThrottlesKey = JSON.stringify(throttles);
    this.send({
      type: 'hello',
      body: {
        device: {
          id: config.deviceId,
          ...(config.driverName.trim() === ''
            ? {}
            : {driverName: config.driverName.trim()}),
          app: 'throttle',
          appVersion: config.appVersion,
        },
        capabilities: [...CAPABILITIES_V1],
        share: config.share,
        ...(this.linesVersion === undefined
          ? {}
          : {linesVersion: this.linesVersion}),
        throttles,
        ...(config.share.locoInfo && locosDigest !== '' ? {locosDigest} : {}),
      },
    });
  }

  private checkSilence(): void {
    const config = this.config;
    const heard = this.status.lastHeardAt;
    if (config === null || heard === undefined) {
      return;
    }
    const silence = this.now() - heard;
    const {state} = this.status;
    if (state === 'connected' && silence >= config.staleAfterS * 1000) {
      this.log('info', 'No data from the control station');
      this.backoffMs = config.retryMinS * 1000;
      this.setStatus({...this.status, state: 'stale'});
      this.scheduleHello();
    } else if (state === 'stale' && silence >= lostAfterMs(config)) {
      this.log('info', 'Control station lost');
      this.loseLever();
    }
  }

  // Lever's data is no longer worth showing: clear it and start over.
  private loseLever(): void {
    this.sessionId = undefined;
    this.sentStates.clear();
    this.linesVersion = undefined;
    this.locosDigestSeen = undefined;
    this.reassembler = new Reassembler();
    this.events.emit('reset', undefined);
    this.setStatus({state: 'trying', capabilities: []});
    this.scheduleHello();
  }

  // --- Receiving ------------------------------------------------------------

  private receive(data: Uint8Array): void {
    const text = decodeUtf8(data);
    if (this.logging) {
      this.log('in', text);
    }
    const decoded = decodeDatagram(text, {
      maxBytes: LINK_LIMITS.maxDatagramBytes,
    });
    switch (decoded.kind) {
      case 'message':
        this.heard(decoded.envelope);
        this.handle(decoded.envelope, decoded.message);
        break;
      case 'part': {
        this.heard(decoded.envelope);
        const result = this.reassembler.add(
          decoded.envelope,
          decoded.part,
          this.now(),
        );
        if (result.kind === 'complete') {
          this.handle(result.envelope, result.message);
        } else if (result.kind === 'unknownType') {
          this.ackIfReliable(result.envelope);
        } else if (result.kind === 'invalid') {
          this.log('info', `Dropped parts: ${result.reason}`);
        }
        break;
      }
      case 'unknownType':
        // A newer minor version: ignore, but acknowledge.
        this.heard(decoded.envelope);
        this.ackIfReliable(decoded.envelope);
        break;
      case 'versionMismatch':
        this.versionMismatch(decoded.version);
        break;
      case 'notLeverLink':
      case 'tooLarge':
      case 'invalid':
        this.log('info', `Dropped datagram (${decoded.kind})`);
        break;
    }
  }

  // Any valid datagram from Lever counts as a sign of life.
  private heard(envelope: Envelope): void {
    const at = this.now();
    if (this.status.state === 'stale') {
      // Back before the lease ran out: data flows again.
      this.setStatus({...this.status, state: 'connected', lastHeardAt: at});
      this.backoffMs = (this.config?.retryMinS ?? 3) * 1000;
      this.scheduleHello();
      this.scheduleResend();
    } else {
      this.status = {...this.status, lastHeardAt: at};
    }
    if (envelope.ses !== undefined && envelope.ses !== this.sessionId) {
      const restarted = this.sessionId !== undefined;
      this.sessionId = envelope.ses;
      this.status = {...this.status, sessionId: envelope.ses};
      if (restarted) {
        this.leverReset('new session');
      }
    }
  }

  // Lever's memory was reset: what it showed is gone, and it needs every
  // declaration again (hello carries the throttles and lines).
  private leverReset(why: string): void {
    this.log('info', `Control station reset (${why})`);
    this.linesVersion = undefined;
    this.locosDigestSeen = undefined;
    this.sentStates.clear();
    this.events.emit('reset', undefined);
    if (this.isLive()) {
      this.sendHello();
      this.sendLocos();
      this.flushStates();
    }
  }

  private ackIfReliable(envelope: Envelope): void {
    if (envelope.rel === true) {
      this.send({type: 'ack', body: {seq: envelope.seq}});
    }
  }

  private handle(envelope: Envelope, message: LinkMessage): void {
    // Acknowledge every reliable message, also a repeated one.
    this.ackIfReliable(envelope);
    if (!this.seen.firstTime(envelope.id, envelope.seq)) {
      return;
    }
    switch (message.type) {
      case 'welcome':
        this.welcome(message.body, envelope.v);
        break;
      case 'ack':
        if (this.resends.ack(message.body.seq)) {
          this.scheduleResend();
        }
        break;
      case 'lines':
        this.linesVersion = message.body.version;
        this.events.emit('lines', message.body);
        break;
      case 'strip':
        this.events.emit('strip', message.body);
        break;
      case 'lineStatus':
        this.events.emit('lineStatus', message.body);
        break;
      case 'driverView':
        this.events.emit('driverView', message.body);
        break;
      case 'notice':
        this.events.emit('notice', {...message.body, receivedAt: this.now()});
        break;
      case 'error':
        this.error(message.body.code, envelope);
        break;
      default:
        // Throttle → Lever types (hello, locos, …): not for us.
        break;
    }
  }

  private welcome(
    body: Body<'welcome'>,
    version: readonly [number, number],
  ): void {
    const config = this.config;
    if (config === null) {
      return;
    }
    const wasLive = this.isLive();
    const projectChanged =
      this.status.project !== undefined &&
      this.status.project.id !== body.project.id;
    const leverChanged =
      this.status.lever !== undefined &&
      this.status.lever.instanceId !== body.lever.instanceId;
    this.backoffMs = config.retryMinS * 1000;
    this.setStatus({
      ...this.status,
      state: 'connected',
      reason: undefined,
      update: undefined,
      lever: body.lever,
      project: body.project,
      version: [version[0], version[1]],
      capabilities: intersectCapabilities(CAPABILITIES_V1, body.capabilities),
      centralUnit: body.centralUnit,
    });
    if (projectChanged || leverChanged) {
      this.leverReset(projectChanged ? 'other project' : 'other Lever');
    }
    this.locosDigestSeen = body.locosDigestSeen;
    if (!this.can('lineChoice')) {
      this.resends.clear();
    }
    if (!wasLive) {
      this.scheduleHello();
      this.sentStates.clear();
      this.flushStates();
      this.scheduleResend();
    }
    if (this.can('lines') && body.linesVersion !== this.linesVersion) {
      this.send({type: 'getLines', body: {}});
    }
    if (this.locosDigestSeen !== this.declarations.locosDigest) {
      this.sendLocos();
    }
  }

  private error(code: string, envelope: Envelope): void {
    switch (code) {
      case 'versionMismatch':
        this.versionMismatch(envelope.v);
        break;
      case 'notAllowed':
      case 'tooManyClients':
        this.log('info', `Refused by the control station: ${code}`);
        this.setStatus({state: 'refused', reason: code, capabilities: []});
        this.scheduleHello();
        break;
      default:
        // tooLarge, rateLimited and newer codes: noted only.
        this.log('info', `Control station error: ${code}`);
        break;
    }
  }

  private versionMismatch(version: readonly [number, number]): void {
    if (this.status.state !== 'versionMismatch') {
      this.log('info', `Protocol version ${version.join('.')} does not match`);
      this.events.emit('reset', undefined);
    }
    this.setStatus({
      state: 'versionMismatch',
      version: [version[0], version[1]],
      update: version[0] > PROTOCOL_MAJOR ? 'throttle' : 'lever',
      capabilities: [],
    });
    this.scheduleHello();
  }

  // --- Declarations ---------------------------------------------------------

  private sendLocos(): void {
    const config = this.config;
    if (
      config === null ||
      !this.isLive() ||
      !config.share.locoInfo ||
      !this.can('locoInfo')
    ) {
      return;
    }
    if (this.declarations.locos.locos.length === 0) {
      return;
    }
    this.send({type: 'locos', body: this.declarations.locos});
  }

  // Sends every changed state that is allowed now, in one message; the rest
  // when their rate allows. Always the latest value; nothing if unchanged.
  private flushStates(): void {
    const config = this.config;
    if (this.stateTimer !== null) {
      clearTimeout(this.stateTimer);
      this.stateTimer = null;
    }
    if (
      config === null ||
      !this.isLive() ||
      !config.share.locoState ||
      !this.can('locoState')
    ) {
      return;
    }
    const minGapMs = 1000 / config.stateRatePerS;
    const now = this.now();
    const ready: LocoState[] = [];
    let nextAt: number | undefined;
    const declared = new Set<number>();
    for (const state of this.declarations.states) {
      declared.add(state.address);
      const key = stateKey(state);
      const sent = this.sentStates.get(state.address);
      if (sent?.key === key) {
        continue;
      }
      const allowedAt = sent === undefined ? now : sent.at + minGapMs;
      if (allowedAt <= now) {
        ready.push(state);
      } else if (nextAt === undefined || allowedAt < nextAt) {
        nextAt = allowedAt;
      }
    }
    for (const address of this.sentStates.keys()) {
      if (!declared.has(address)) {
        this.sentStates.delete(address);
      }
    }
    for (let i = 0; i < ready.length; i += MAX_STATES_PER_MESSAGE) {
      const batch = ready.slice(i, i + MAX_STATES_PER_MESSAGE);
      this.send({type: 'locoState', body: {states: batch}});
      for (const state of batch) {
        this.sentStates.set(state.address, {key: stateKey(state), at: now});
      }
    }
    if (nextAt !== undefined) {
      this.stateTimer = setTimeout(() => {
        this.stateTimer = null;
        this.flushStates();
      }, nextAt - now);
    }
  }

  // --- Reliability ----------------------------------------------------------

  private scheduleResend(): void {
    if (this.resendTimer !== null) {
      clearTimeout(this.resendTimer);
      this.resendTimer = null;
    }
    const next = this.resends.nextDueAt();
    // Resent only while Lever answers; a welcome or new data restarts it.
    if (next === undefined || !this.isLive()) {
      return;
    }
    this.resendTimer = setTimeout(
      () => {
        this.resendTimer = null;
        for (const entry of this.resends.due(this.now())) {
          this.sendDatagrams(entry.payload);
        }
        this.scheduleResend();
      },
      Math.max(0, next - this.now()),
    );
  }

  // --- Sending --------------------------------------------------------------

  private nextSeq(): number {
    return this.seq++;
  }

  private encode(
    message: OutgoingMessage,
    seq: number,
    reliable = false,
  ): string[] {
    const config = this.config;
    if (config === null) {
      return [];
    }
    try {
      return encodeDatagrams(
        {
          id: config.deviceId,
          ...(this.sessionId === undefined ? {} : {ses: this.sessionId}),
          seq,
          ...(reliable ? {rel: true} : {}),
          ts: this.now(),
        },
        message,
        {maxBytes: config.maxDatagramBytes ?? LINK_DEFAULTS.maxDatagramBytes},
      );
    } catch (error) {
      // Never let a message we cannot encode reach the network or driving.
      const reason =
        error instanceof LinkEncodeError ? error.message : String(error);
      this.log('info', `Not sent (${message.type}): ${reason}`);
      return [];
    }
  }

  private send(message: OutgoingMessage): void {
    if (this.transport === null) {
      return;
    }
    this.sendDatagrams(this.encode(message, this.nextSeq()));
  }

  private sendDatagrams(datagrams: string[]): void {
    for (const text of datagrams) {
      if (this.logging) {
        this.log('out', text);
      }
      this.transport?.send(encodeUtf8(text));
    }
  }

  private setStatus(status: LinkStatus): void {
    this.status =
      this.sessionId === undefined
        ? status
        : {...status, sessionId: this.sessionId};
    this.events.emit('status', status);
  }

  private log(direction: LinkEvents['log']['direction'], text: string): void {
    if (this.logging || direction === 'info') {
      this.events.emit('log', {direction, text});
    }
  }
}
