// TEST-ONLY fake Lever: the Lever side of the driver link, enough to drive
// Throttle's link client in Jest (through FakeLinkTransport) and on the
// emulator (scripts/fake-lever.mjs). Built on the protocol package.
//
// Runs in plain Node 24 too (type stripping), so: relative imports end in
// `.ts`, type-only imports use `import type`, no enums or parameter
// properties, and nothing from React Native or the app.
import {
  encodeDatagrams,
  decodeDatagram,
} from '../../../packages/driver-link-protocol/src/codec.ts';
import type {
  Envelope,
  OutgoingMessage,
} from '../../../packages/driver-link-protocol/src/codec.ts';
import {Reassembler} from '../../../packages/driver-link-protocol/src/chunking.ts';
import {CAPABILITIES_V1} from '../../../packages/driver-link-protocol/src/capabilities.ts';
import {textDigest} from '../../../packages/driver-link-protocol/src/digest.ts';
import {newLinkId} from '../../../packages/driver-link-protocol/src/ids.ts';
import type {
  LinkLine,
  LinkMessage,
  LocoState,
  MessageBodyInput,
} from '../../../packages/driver-link-protocol/src/messages.ts';
import {SeenSequences} from '../../../packages/driver-link-protocol/src/reliability.ts';

export type Peer = {address: string; port: number};

type Phone = {
  deviceId: string;
  peer: Peer;
  driverName?: string;
  lastHeardAt: number;
  // The digest in the last hello, and the one echoed in welcome: the last
  // hello's digest once a `locos` arrived after it. (The contract leaves
  // open how Lever picks locosDigestSeen; this is the fake's guess.)
  helloDigest?: string;
  locosDigestSeen?: string;
  states: Map<number, LocoState>;
  // Addresses on its throttles, lead first, per slot.
  throttles: {slot: number; addresses: number[]}[];
};

type Strip = MessageBodyInput<'strip'>;
type DriverView = MessageBodyInput<'driverView'>;
type LineStatus = MessageBodyInput<'lineStatus'>;

export type FakeLeverOptions = {
  now?: () => number;
  send: (text: string, to: Peer) => void;
  refreshIntervalMs?: number;
  maxDatagramBytes?: number;
};

const pseudoRandom = (length: number): Uint8Array =>
  Uint8Array.from({length}, () => Math.floor(Math.random() * 256));

export const DEFAULT_LINES: LinkLine[] = [
  {
    id: 'line-pun',
    name: 'Punainen',
    shortName: 'Pun',
    color: '#c62828',
    loop: true,
    directional: false,
    directions: [],
    directionRequired: false,
  },
  {
    id: 'line-kel',
    name: 'Keltainen',
    shortName: 'Kel',
    color: '#f9a825',
    loop: true,
    directional: false,
    directions: [],
    directionRequired: false,
  },
  {
    id: 'line-branch',
    name: 'Branch line',
    shortName: 'Br',
    color: '#1565c0',
    loop: false,
    directional: true,
    directions: [
      {id: 'dir-up', name: 'Up to Sissach'},
      {id: 'dir-down', name: 'Down to olten'},
    ],
    directionRequired: true,
  },
];

// Many lines with long names, so `lines` needs several parts.
export const manyLines = (count: number): LinkLine[] =>
  Array.from({length: count}, (_, i) => ({
    id: `line-${i}`,
    name: `Line number ${i} through olten, inselburg-dettingen and Sissach`,
    shortName: `L${i}`,
    color: '#2e7d32',
    loop: false,
    directional: false,
    directions: [],
    directionRequired: false,
  }));

// A lineStatus for a line: one passage per station, the first set along
// the line, the second with a turnout against.
export const sampleLineStatus = (
  lineId: string,
  directionId?: string,
): LineStatus => ({
  lineId,
  ...(directionId === undefined ? {} : {directionId}),
  passages: [
    {
      station: {viewId: 'view-olten', name: 'olten'},
      entry: {exitId: 'exit-ol-1', name: 'OL_381'},
      leadsTo: {kind: 'exit', exitId: 'exit-ol-2', name: 'OL_389'},
      alongLine: true,
      turnouts: [
        {id: 't-11', name: '11', position: 'straight', certainty: 'confirmed'},
        {id: 't-12', name: '12', position: 'diverging', certainty: 'reported'},
      ],
      signals: [{id: 's-1', name: 'A1', aspect: 'proceed', label: 'Aja'}],
      routes: [{id: 'r-1', state: 'set', fromName: 'OL_381', toName: 'OL_389'}],
      level: 2,
    },
    {
      station: {viewId: 'view-sissach', name: 'Sissach'},
      entry: {exitId: 'exit-si-1', name: 'SI_101'},
      leadsTo: {kind: 'against', turnoutId: 't-31', name: '31'},
      alongLine: false,
      turnouts: [
        {id: 't-31', name: '31', position: 'diverging', certainty: 'unknown'},
      ],
      signals: [{id: 's-2', name: 'C', aspect: 'stop', label: 'Seis'}],
      routes: [],
      level: 1,
    },
  ],
  stale: false,
});

// A driver view for a loco Lever has a train for (Level 3, held at a
// signal), or with automatic driving.
export const sampleDriverView = (
  address: number,
  options: {auto?: boolean; controlled?: boolean} = {},
): DriverView => ({
  address,
  train: {
    id: `train-${address}`,
    blockName: 'Track 3',
    stationName: 'olten',
    directionKnown: true,
  },
  freeAhead: 2,
  endsBy: 'signalAtStop',
  signalAhead: {name: 'A1', aspect: 'stop', label: 'Seis'},
  routeAhead: {state: 'setting', toName: 'Sissach'},
  nearestOccupied: {blocksAhead: 4, address: 44},
  level: options.auto === true ? 4 : 3,
  hold: 'signalAtStop',
  controlled: options.controlled ?? false,
  ...(options.auto === true
    ? {auto: {state: 'running', nextStopName: 'Sissach'}}
    : {}),
  stale: false,
});

export class FakeLever {
  readonly instanceId: string;
  sessionId: string;
  projectId = 'prj-mhq8gg07-2y8a86xs5w';
  projectName = 'Club layout';
  // The version this fake speaks; set [2, 0] for a newer major, [1, 5] for
  // a newer minor.
  version: [number, number] = [1, 0];
  capabilities: string[] = [...CAPABILITIES_V1];
  centralUnit: 'connected' | 'interrupted' | 'lost' = 'connected';
  // Answers nothing and ignores everything while true.
  silent = false;
  // Refuses every hello with this error code (e.g. 'tooManyClients').
  refuseWith: string | null = null;
  lines: LinkLine[] = DEFAULT_LINES;
  linesVersion: string;
  readonly phones = new Map<string, Phone>();
  readonly strips = new Map<number, Strip>();
  readonly driverViews = new Map<number, DriverView>();
  // The last `locos` body per phone.
  readonly locos = new Map<
    string,
    Extract<LinkMessage, {type: 'locos'}>['body']
  >();
  // Every message received, decoded (for assertions).
  readonly received: {type: string; envelope: Envelope; body: unknown}[] = [];
  // Seqs of reliable messages sent and not yet acknowledged.
  readonly unacked = new Set<number>();

  private readonly now: () => number;
  private readonly sendText: (text: string, to: Peer) => void;
  private readonly maxDatagramBytes: number;
  private readonly refreshIntervalMs: number;
  private readonly seen = new SeenSequences();
  private readonly reassembler = new Reassembler();
  private seq: number;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: FakeLeverOptions) {
    this.now = options.now ?? Date.now;
    this.sendText = options.send;
    this.maxDatagramBytes = options.maxDatagramBytes ?? 1200;
    this.refreshIntervalMs = options.refreshIntervalMs ?? 2000;
    this.instanceId = newLinkId('lvr', this.now(), pseudoRandom);
    this.sessionId = newLinkId('ses', this.now(), pseudoRandom);
    this.seq = this.now();
    this.linesVersion = textDigest(JSON.stringify(this.lines));
  }

  // Sends strips, line status and driver views every refresh interval, as
  // Lever does.
  start(): void {
    this.stop();
    this.refreshTimer = setInterval(() => {
      this.refresh();
    }, this.refreshIntervalMs);
  }

  stop(): void {
    if (this.refreshTimer !== null) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  // --- Staging --------------------------------------------------------------

  setLines(lines: LinkLine[]): void {
    this.lines = lines;
    this.linesVersion = textDigest(JSON.stringify(lines));
  }

  // Lever restarted: new session, memory gone.
  restart(): void {
    this.sessionId = newLinkId('ses', this.now() + 1, pseudoRandom);
    this.phones.clear();
    this.locos.clear();
    this.strips.clear();
    this.driverViews.clear();
    this.unacked.clear();
  }

  // The operator changes a strip's line (reliable), with a notice.
  operatorSetLine(
    address: number,
    line: {lineId: string; directionId?: string} | null,
  ): void {
    const strip = this.strips.get(address);
    if (strip === undefined) {
      return;
    }
    const next: Strip = {
      ...strip,
      lineSetBy: 'operator',
      lineSetAt: this.now(),
    };
    if (line === null) {
      delete next.line;
    } else {
      next.line = line;
    }
    this.strips.set(address, next);
    this.toPhonesDriving(address, {type: 'strip', body: next}, true);
    this.toPhonesDriving(
      address,
      {type: 'notice', body: {code: 'stripChangedByOperator', address}},
      true,
    );
  }

  // A loco data conflict, optionally with a stopped automatic run.
  conflict(address: number, automationStopped: boolean): void {
    const strip = this.strips.get(address);
    if (strip === undefined) {
      return;
    }
    const next: Strip = {
      ...strip,
      conflict: {fields: ['maxSpeedKmh', 'braking'], automationStopped},
    };
    this.strips.set(address, next);
    this.toPhonesDriving(address, {type: 'strip', body: next}, false);
    this.toPhonesDriving(
      address,
      {
        type: 'notice',
        body: {code: 'locoConflict', address, params: {fields: 'braking'}},
      },
      true,
    );
    if (automationStopped) {
      this.toPhonesDriving(
        address,
        {type: 'notice', body: {code: 'automationStopped', address}},
        true,
      );
    }
  }

  setDriverView(address: number, view: DriverView | null): void {
    if (view === null) {
      this.driverViews.delete(address);
    } else {
      this.driverViews.set(address, view);
    }
  }

  // Sends invalid datagrams to every phone.
  sendGarbage(): void {
    for (const phone of this.phones.values()) {
      this.sendText('not json at all', phone.peer);
      this.sendText(JSON.stringify({p: 'other-protocol'}), phone.peer);
      this.sendText(
        JSON.stringify({p: 'lever-link', v: [1, 0], t: 'strip', id: 'x'}),
        phone.peer,
      );
      this.sendText(
        JSON.stringify({
          p: 'lever-link',
          v: [1, 0],
          t: 'strip',
          id: this.instanceId,
          ses: this.sessionId,
          seq: this.nextSeq(),
          body: {address: 0, addresses: [], phoneSilent: 'no'},
        }),
        phone.peer,
      );
    }
  }

  // --- Receiving ------------------------------------------------------------

  receive(text: string, from: Peer): void {
    if (this.silent) {
      return;
    }
    const decoded = decodeDatagram(text, {maxBytes: this.maxDatagramBytes});
    if (decoded.kind === 'versionMismatch') {
      this.sendTo(from, {type: 'error', body: {code: 'versionMismatch'}});
      return;
    }
    if (decoded.kind === 'part') {
      const result = this.reassembler.add(
        decoded.envelope,
        decoded.part,
        this.now(),
      );
      if (result.kind === 'complete') {
        this.handle(result.envelope, result.message, from);
      }
      return;
    }
    if (decoded.kind !== 'message') {
      return;
    }
    if (this.version[0] !== decoded.envelope.v[0]) {
      this.sendTo(from, {type: 'error', body: {code: 'versionMismatch'}});
      return;
    }
    this.handle(decoded.envelope, decoded.message, from);
  }

  private handle(envelope: Envelope, message: LinkMessage, from: Peer): void {
    if (envelope.rel === true) {
      this.sendTo(from, {type: 'ack', body: {seq: envelope.seq}});
    }
    if (!this.seen.firstTime(envelope.id, envelope.seq)) {
      return;
    }
    this.received.push({type: message.type, envelope, body: message.body});
    const phone = this.phones.get(envelope.id);
    switch (message.type) {
      case 'hello':
        if (this.refuseWith !== null) {
          this.sendTo(from, {type: 'error', body: {code: this.refuseWith}});
          return;
        }
        this.hello(envelope.id, message.body, from);
        break;
      case 'locos':
        if (phone !== undefined) {
          phone.locosDigestSeen = phone.helloDigest;
          this.locos.set(envelope.id, message.body);
        }
        break;
      case 'locoState':
        if (phone !== undefined) {
          for (const state of message.body.states) {
            phone.states.set(state.address, state);
          }
        }
        break;
      case 'setLine':
        this.driverSetLine(message.body);
        break;
      case 'getLines':
        this.sendTo(from, {
          type: 'lines',
          body: {version: this.linesVersion, lines: this.lines},
        });
        break;
      case 'ack':
        this.unacked.delete(message.body.seq);
        break;
      case 'bye':
        this.phones.delete(envelope.id);
        break;
      default:
        break;
    }
  }

  private hello(
    deviceId: string,
    body: Extract<LinkMessage, {type: 'hello'}>['body'],
    from: Peer,
  ): void {
    const phone: Phone = this.phones.get(deviceId) ?? {
      deviceId,
      peer: from,
      states: new Map(),
      throttles: [],
      lastHeardAt: 0,
    };
    phone.peer = from;
    phone.driverName = body.device.driverName;
    phone.helloDigest = body.locosDigest;
    phone.lastHeardAt = this.now();
    phone.throttles = body.throttles.map((throttle) => ({
      slot: throttle.slot,
      addresses: throttle.addresses,
    }));
    this.phones.set(deviceId, phone);
    for (const throttle of body.throttles) {
      const lead = throttle.addresses[0];
      const existing = this.strips.get(lead);
      // A hello value is taken only when Lever has none (contract 8).
      this.strips.set(lead, {
        address: lead,
        addresses: throttle.addresses,
        driverName: body.device.driverName,
        deviceId,
        source: 'phone',
        phoneSilent: false,
        lastHeardAt: this.now(),
        ...(existing === undefined
          ? throttle.line === undefined
            ? {}
            : {line: throttle.line, lineSetBy: 'driver', lineSetAt: this.now()}
          : {
              line: existing.line,
              lineSetBy: existing.lineSetBy,
              lineSetAt: existing.lineSetAt,
              conflict: existing.conflict,
            }),
      });
    }
    this.sendTo(from, {
      type: 'welcome',
      body: {
        lever: {instanceId: this.instanceId, appVersion: '0.4.0-fake'},
        project: {id: this.projectId, name: this.projectName},
        capabilities: this.capabilities,
        linesVersion: this.linesVersion,
        ...(phone.locosDigestSeen === undefined
          ? {}
          : {locosDigestSeen: phone.locosDigestSeen}),
        centralUnit: this.centralUnit,
      },
    });
  }

  private driverSetLine(
    body: Extract<LinkMessage, {type: 'setLine'}>['body'],
  ): void {
    const strip = this.strips.get(body.address);
    if (strip === undefined) {
      return;
    }
    const next: Strip = {...strip, lineSetBy: 'driver', lineSetAt: this.now()};
    if (body.lineId === null) {
      delete next.line;
    } else {
      next.line = {
        lineId: body.lineId,
        ...(body.directionId === undefined
          ? {}
          : {directionId: body.directionId}),
      };
    }
    this.strips.set(body.address, next);
    this.toPhonesDriving(body.address, {type: 'strip', body: next}, false);
  }

  // --- Sending --------------------------------------------------------------

  // What Lever sends every refresh interval: each phone's strips, the line
  // status of their lines, and driver views for staged trains.
  refresh(): void {
    if (this.silent) {
      return;
    }
    for (const phone of this.phones.values()) {
      for (const throttle of phone.throttles) {
        const lead = throttle.addresses[0];
        const strip = this.strips.get(lead);
        if (strip === undefined) {
          continue;
        }
        const state = phone.states.get(lead);
        this.sendTo(phone.peer, {
          type: 'strip',
          body: {
            ...strip,
            ...(state === undefined
              ? {}
              : {
                  state: {
                    speedSteps: state.speedSteps,
                    step: state.step,
                    eStop: state.eStop,
                    forward: state.forward,
                    confirmed: state.confirmed,
                    from: 'phone',
                  },
                }),
          },
        });
        if (strip.line !== undefined) {
          this.sendTo(phone.peer, {
            type: 'lineStatus',
            body: {
              ...sampleLineStatus(strip.line.lineId, strip.line.directionId),
              stale: this.centralUnit !== 'connected',
            },
          });
        }
        const view = this.driverViews.get(lead);
        if (view !== undefined) {
          this.sendTo(phone.peer, {type: 'driverView', body: view});
        }
      }
    }
  }

  private toPhonesDriving(
    address: number,
    message: OutgoingMessage,
    reliable: boolean,
  ): void {
    for (const phone of this.phones.values()) {
      if (phone.throttles.some((t) => t.addresses[0] === address)) {
        this.sendTo(phone.peer, message, reliable);
      }
    }
  }

  private nextSeq(): number {
    return this.seq++;
  }

  sendTo(to: Peer, message: OutgoingMessage, reliable = false): void {
    if (this.silent) {
      return;
    }
    const seq = this.nextSeq();
    if (reliable) {
      this.unacked.add(seq);
    }
    for (const text of encodeDatagrams(
      {
        id: this.instanceId,
        ses: this.sessionId,
        seq,
        ...(reliable ? {rel: true} : {}),
        ts: this.now(),
      },
      message,
      {maxBytes: this.maxDatagramBytes, version: this.version},
    )) {
      this.sendText(text, to);
    }
  }
}
