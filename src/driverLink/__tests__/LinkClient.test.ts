import {
  LINK_CHECK_INTERVAL_MS,
  LinkClient,
  LinkConfig,
  LinkEvents,
  LinkStatus,
} from '../LinkClient';
import {LINK_DEFAULTS, LocoState} from '../protocol';
import {manyLines} from '../testUtils/fakeLever';
import {fakeLeverSetup} from '../testUtils/fakeLinkTransport';

const config = (overrides: Partial<LinkConfig> = {}): LinkConfig => ({
  host: '192.168.0.50',
  port: 21110,
  deviceId: 'thr-mx0uswjr-cqo01wyx07jw',
  driverName: 'Aino',
  appVersion: '0.3.0',
  share: {locoInfo: true, locoState: true, functions: true},
  helloIntervalS: 3,
  staleAfterS: 6,
  retryMinS: 3,
  retryMaxS: 30,
  stateRatePerS: 4,
  ...overrides,
});

const state = (overrides: Partial<LocoState> = {}): LocoState => ({
  address: 3,
  speedSteps: 128,
  step: 0,
  eStop: false,
  forward: true,
  functions: {'0': true, '1': false},
  confirmed: true,
  ...overrides,
});

const declarations = (states: LocoState[] = [state()]) => ({
  throttles: [{slot: 0, addresses: [3], kind: 'loco' as const}],
  locos: {
    locos: [
      {
        address: 3,
        name: 'Re 4/4 II',
        speedSteps: 128 as const,
        maxSpeedKmh: 140,
        acceleration: 5,
        braking: 5,
      },
    ],
    consists: [],
  },
  locosDigest: 'digest-1',
  states,
});

// Lets the async socket open complete.
const settle = () => jest.advanceTimersByTimeAsync(0);

const setup = async (
  options: {connect?: boolean; config?: LinkConfig} = {},
) => {
  const now = () => Date.now();
  const fake = fakeLeverSetup({now});
  const client = new LinkClient(fake.createTransport, now);
  const statuses: LinkStatus[] = [];
  const events: {[K in keyof LinkEvents]?: LinkEvents[K][]} = {};
  client.on('status', (status) => statuses.push(status));
  const record = <K extends keyof LinkEvents>(name: K) =>
    client.on(name, (payload) => {
      const list: LinkEvents[K][] = events[name] ?? [];
      list.push(payload);
      events[name] = list as (typeof events)[K];
    });
  record('reset');
  record('lines');
  record('strip');
  record('lineStatus');
  record('driverView');
  record('notice');
  const count = (name: keyof LinkEvents) => events[name]?.length ?? 0;
  if (options.connect !== false) {
    client.declare(declarations());
    client.configure(options.config ?? config());
    await settle();
  }
  const sentTypes = () =>
    fake.current().sent.map((text) => (JSON.parse(text) as {t: string}).t);
  return {...fake, client, statuses, events, count, sentTypes};
};

beforeEach(() => {
  jest.useFakeTimers({now: Date.UTC(2026, 10, 29, 12)});
});

afterEach(() => {
  jest.useRealTimers();
});

describe('switching the link on and off', () => {
  it('opens no socket while off or without an address', async () => {
    const {client, transports} = await setup({connect: false});
    client.configure(null);
    client.configure(config({host: ''}));
    client.configure(config({deviceId: ''}));
    await settle();
    expect(transports).toHaveLength(0);
    expect(client.getStatus().state).toBe('off');
  });

  it('says hello, is welcomed and fetches the lines', async () => {
    const {client, current, events, sentTypes} = await setup();
    expect(current().host).toBe('192.168.0.50');
    expect(current().port).toBe(21110);
    expect(sentTypes().slice(0, 1)).toEqual(['hello']);
    expect(client.getStatus()).toMatchObject({
      state: 'connected',
      project: {name: 'Club layout'},
      version: [1, 0],
      centralUnit: 'connected',
    });
    expect(client.getStatus().capabilities).toContain('lineStatus');
    expect(sentTypes()).toContain('getLines');
    expect(events.lines?.[0]?.lines.map((line) => line.shortName)).toEqual([
      'Pun',
      'Kel',
      'Br',
    ]);
  });

  it('declares the phone in hello as the contract says', async () => {
    const {current} = await setup();
    const hello = current().sentOf('hello')[0].body;
    expect(hello).toMatchObject({
      device: {
        id: 'thr-mx0uswjr-cqo01wyx07jw',
        driverName: 'Aino',
        app: 'throttle',
        appVersion: '0.3.0',
      },
      share: {locoInfo: true, locoState: true, functions: true},
      throttles: [{slot: 0, addresses: [3], kind: 'loco'}],
      locosDigest: 'digest-1',
    });
  });

  it('starts its seq at the clock and echoes the session', async () => {
    const {current, lever} = await setup();
    const sent = current().sent.map(
      (text) => JSON.parse(text) as {seq: number; ses?: string},
    );
    expect(sent[0].seq).toBe(Date.UTC(2026, 10, 29, 12));
    expect(sent[sent.length - 1].ses).toBe(lever.sessionId);
  });

  it('renews the lease every hello interval', async () => {
    const {current} = await setup();
    current().takeSent();
    jest.advanceTimersByTime(3000);
    expect(current().sentOf('hello')).toHaveLength(1);
    jest.advanceTimersByTime(3000);
    expect(current().sentOf('hello')).toHaveLength(2);
  });

  it('says bye and closes when switched off', async () => {
    const {client, current, count} = await setup();
    client.configure(null);
    expect(current().sentOf('bye')).toHaveLength(1);
    expect(current().closed).toBe(true);
    expect(client.getStatus().state).toBe('off');
    expect(count('reset')).toBe(1);
  });

  it('reopens on a new address, keeping the socket for other changes', async () => {
    const {client, transports} = await setup();
    client.configure(config({driverName: 'Eero'}));
    expect(transports).toHaveLength(1);
    client.configure(config({host: '192.168.0.51'}));
    await settle();
    expect(transports).toHaveLength(2);
    expect(transports[0].sentOf('bye')).toHaveLength(1);
    expect(transports[1].host).toBe('192.168.0.51');
  });

  it('retries when the socket cannot be opened', async () => {
    const {client, transports, createTransport} = await setup({
      connect: false,
    });
    let first = true;
    const failing = new LinkClient(() => {
      const transport = createTransport();
      transport.failOpen = first;
      first = false;
      return transport;
    });
    failing.configure(config());
    await settle();
    expect(failing.getStatus()).toMatchObject({
      state: 'trying',
      reason: 'socket',
    });
    await jest.advanceTimersByTimeAsync(3000);
    expect(transports).toHaveLength(2);
    expect(failing.getStatus().state).toBe('connected');
    failing.dispose();
    client.dispose();
  });
});

describe('silence and backoff', () => {
  it('tries with backoff 3 s → 30 s while nothing answers', async () => {
    const {lever, client, current} = await setup({connect: false});
    lever.silent = true;
    client.configure(config());
    await settle();
    expect(client.getStatus().state).toBe('trying');
    const helloTimes: number[] = [];
    const start = Date.now();
    for (let t = 0; t <= 140; t++) {
      if (current().sentOf('hello').length > helloTimes.length) {
        helloTimes.push((Date.now() - start) / 1000);
      }
      jest.advanceTimersByTime(1000);
    }
    expect(helloTimes).toEqual([0, 3, 9, 21, 45, 75, 105, 135]);
  });

  it('shows stale data after 6 s of silence, then loses Lever', async () => {
    const {lever, client, count} = await setup();
    lever.silent = true;
    jest.advanceTimersByTime(5000);
    expect(client.getStatus().state).toBe('connected');
    jest.advanceTimersByTime(1000 + LINK_CHECK_INTERVAL_MS);
    expect(client.getStatus().state).toBe('stale');
    expect(count('reset')).toBe(0);
    jest.advanceTimersByTime(30000);
    expect(client.getStatus().state).toBe('trying');
    expect(count('reset')).toBe(1);
  });

  it('comes back when Lever answers again', async () => {
    const {lever, client} = await setup();
    lever.silent = true;
    jest.advanceTimersByTime(8000);
    expect(client.getStatus().state).toBe('stale');
    lever.silent = false;
    jest.advanceTimersByTime(6000);
    expect(client.getStatus().state).toBe('connected');
  });
});

describe('Lever restarting', () => {
  it('resets what is shown and declares everything again', async () => {
    const {lever, client, current, count, sentTypes} = await setup();
    current().takeSent();
    lever.restart();
    jest.advanceTimersByTime(3000);
    expect(count('reset')).toBe(1);
    expect(client.getStatus().sessionId).toBe(lever.sessionId);
    expect(sentTypes()).toEqual(
      expect.arrayContaining(['hello', 'locos', 'locoState', 'getLines']),
    );
    // Lever has the phone again.
    expect(lever.phones.size).toBe(1);
  });

  it('notices a restart that happened while the app was in the background', async () => {
    const {lever, client, count} = await setup();
    client.suspend();
    lever.restart();
    client.resume();
    await settle();
    expect(count('reset')).toBe(1);
    expect(client.getStatus().state).toBe('connected');
  });
});

describe('versions and refusals', () => {
  it('reports a newer major version: Throttle needs updating', async () => {
    const {lever, client} = await setup({connect: false});
    lever.version = [2, 0];
    client.configure(config());
    await settle();
    expect(client.getStatus()).toMatchObject({
      state: 'versionMismatch',
      update: 'throttle',
      version: [2, 0],
    });
  });

  it('reports an older major version: Lever needs updating', async () => {
    const {current, client} = await setup();
    current().deliver(
      JSON.stringify({p: 'lever-link', v: [0, 9], t: 'welcome', id: 'x'}),
    );
    expect(client.getStatus()).toMatchObject({
      state: 'versionMismatch',
      update: 'lever',
    });
  });

  it('asks again only at the longest interval after a mismatch', async () => {
    const {lever, client, current} = await setup({connect: false});
    lever.version = [2, 0];
    client.configure(config());
    await settle();
    current().takeSent();
    jest.advanceTimersByTime(29000);
    expect(current().sentOf('hello')).toHaveLength(0);
    jest.advanceTimersByTime(1000);
    expect(current().sentOf('hello')).toHaveLength(1);
  });

  it('works with a newer minor version, ignoring what it does not know', async () => {
    const {lever, client, current} = await setup({connect: false});
    lever.version = [1, 5];
    client.configure(config());
    await settle();
    expect(client.getStatus()).toMatchObject({
      state: 'connected',
      version: [1, 5],
    });
    current().takeSent();
    current().deliver(
      JSON.stringify({
        p: 'lever-link',
        v: [1, 5],
        t: 'routeRequestAnswer',
        id: lever.instanceId,
        ses: lever.sessionId,
        seq: 99,
        rel: true,
        body: {anything: 1},
      }),
    );
    expect(
      current()
        .sentOf('ack')
        .map((ack) => ack.body),
    ).toEqual([{seq: 99}]);
    expect(client.getStatus().state).toBe('connected');
  });

  it('uses only the capabilities both sides have', async () => {
    const {lever, client, sentTypes} = await setup({connect: false});
    lever.capabilities = ['lines', 'strips', 'chunking', 'requests'];
    client.declare(declarations());
    client.configure(config());
    await settle();
    expect(client.getStatus().capabilities).toEqual([
      'lines',
      'strips',
      'chunking',
    ]);
    expect(sentTypes()).not.toContain('locos');
    expect(sentTypes()).not.toContain('locoState');
  });

  it('shows a refusal and asks again only at the longest interval', async () => {
    const {lever, client, current} = await setup({connect: false});
    lever.refuseWith = 'tooManyClients';
    client.configure(config());
    await settle();
    expect(client.getStatus()).toMatchObject({
      state: 'refused',
      reason: 'tooManyClients',
    });
    lever.refuseWith = null;
    jest.advanceTimersByTime(30000);
    expect(client.getStatus().state).toBe('connected');
    expect(current().sentOf('hello').length).toBe(2);
  });
});

describe('reliable messages', () => {
  it('resends setLine with doubling backoff until acknowledged', async () => {
    const {client, current, lever} = await setup();
    current().dropOutgoing = true;
    current().takeSent();
    client.setLine(3, {lineId: 'line-pun'});
    const times: number[] = [];
    for (let t = 0; t <= 20000; t += 100) {
      const count = current().sentOf('setLine').length;
      while (times.length < count) {
        times.push(t);
      }
      jest.advanceTimersByTime(100);
    }
    expect(times).toEqual([0, 500, 1500, 3500, 7500, 15500]);
    expect(current().sentOf('setLine')[0]).toMatchObject({
      rel: true,
      body: {address: 3, lineId: 'line-pun'},
    });
    // Delivered at last: the ack stops the resending.
    current().dropOutgoing = false;
    jest.advanceTimersByTime(8000);
    expect(lever.strips.get(3)?.line).toEqual({lineId: 'line-pun'});
    current().takeSent();
    jest.advanceTimersByTime(30000);
    expect(current().sentOf('setLine')).toHaveLength(0);
  });

  it('replaces an unacknowledged choice with a newer one', async () => {
    const {client, current} = await setup();
    current().dropOutgoing = true;
    current().takeSent();
    client.setLine(3, {lineId: 'line-pun'});
    client.setLine(3, null);
    jest.advanceTimersByTime(600);
    const bodies = current()
      .sentOf('setLine')
      .map((message) => message.body);
    expect(bodies).toEqual([
      {address: 3, lineId: 'line-pun'},
      {address: 3, lineId: null},
      {address: 3, lineId: null},
    ]);
  });

  it('acknowledges operator edits, also repeated ones, and applies them once', async () => {
    const {client, lever, current, count} = await setup();
    jest.advanceTimersByTime(3000);
    const before = count('strip');
    current().takeSent();
    // The operator's edit arrives twice (its first ack was lost).
    const deliveries: string[] = [];
    const deliver = current().deliver.bind(current());
    current().deliver = (text) => {
      deliveries.push(text);
      deliver(text);
    };
    lever.operatorSetLine(3, {lineId: 'line-kel'});
    const edit = deliveries.find((text) => text.includes('"rel":true'));
    expect(edit).toBeDefined();
    deliver(edit ?? '');
    const acks = current().sentOf('ack');
    expect(acks.length).toBeGreaterThanOrEqual(3);
    expect(count('strip')).toBe(before + 1);
    expect(count('notice')).toBe(1);
    client.dispose();
  });
});

describe('chunking and validation', () => {
  it('reassembles lines sent in parts', async () => {
    const {lever, client, events} = await setup({connect: false});
    lever.setLines(manyLines(20));
    client.configure(config());
    await settle();
    expect(events.lines?.[0]?.lines).toHaveLength(20);
  });

  it('drops parts that never complete, and gets the lines on the next try', async () => {
    const {lever, client, events, current} = await setup({connect: false});
    lever.setLines(manyLines(20));
    client.configure(config());
    let lost = false;
    current().filterIncoming = (text) => {
      if (!lost && text.includes('"index":1,')) {
        lost = true;
        return false;
      }
      return true;
    };
    await settle();
    expect(lost).toBe(true);
    expect(events.lines).toBeUndefined();
    // The next welcome still shows newer lines: asked again, complete now.
    jest.advanceTimersByTime(3000);
    expect(events.lines?.[0]?.lines).toHaveLength(20);
  });

  it('drops invalid datagrams without counting them as a sign of life', async () => {
    const {lever, client, count} = await setup();
    lever.silent = true;
    jest.advanceTimersByTime(5000);
    lever.silent = false;
    // Garbage only (lever stays quiet otherwise).
    lever.sendGarbage();
    lever.silent = true;
    jest.advanceTimersByTime(2000);
    expect(client.getStatus().state).toBe('stale');
    expect(count('strip')).toBe(0);
  });
});

describe('declarations', () => {
  it('sends figures, and states at most stateRatePerS per loco, always the latest', async () => {
    const {client, current} = await setup();
    expect(current().sentOf('locos')).toHaveLength(1);
    expect(current().sentOf('locoState')).toHaveLength(1);
    current().takeSent();
    // Four changes within 250 ms: one now is not allowed (sent at 0), so
    // only the latest goes out when the rate allows.
    for (const step of [10, 20, 30, 40]) {
      client.declare(declarations([state({step})]));
      jest.advanceTimersByTime(50);
    }
    jest.advanceTimersByTime(250);
    const sent = current()
      .sentOf('locoState')
      .map((message) => (message.body as {states: LocoState[]}).states[0].step);
    expect(sent).toEqual([40]);
    current().takeSent();
    client.declare(declarations([state({step: 40})]));
    jest.advanceTimersByTime(1000);
    expect(current().sentOf('locoState')).toHaveLength(0);
  });

  it('never sends what sharing is off for', async () => {
    const {client, current} = await setup({
      config: config({
        share: {locoInfo: false, locoState: false, functions: false},
      }),
    });
    client.declare(declarations([state({step: 99})]));
    jest.advanceTimersByTime(10000);
    expect(current().sentOf('locos')).toHaveLength(0);
    expect(current().sentOf('locoState')).toHaveLength(0);
    const hello = current().sentOf('hello')[0].body as {
      locosDigest?: string;
      share: unknown;
    };
    expect(hello.locosDigest).toBeUndefined();
    expect(hello.share).toEqual({
      locoInfo: false,
      locoState: false,
      functions: false,
    });
  });

  it('sends a new throttle set at once', async () => {
    const {client, current} = await setup();
    current().takeSent();
    client.declare({
      ...declarations(),
      throttles: [
        {slot: 0, addresses: [3], kind: 'loco'},
        {slot: 1, addresses: [44], kind: 'address'},
      ],
    });
    expect(current().sentOf('hello')).toHaveLength(1);
  });

  it('keeps datagrams within the limit', async () => {
    const {current} = await setup();
    jest.advanceTimersByTime(10000);
    for (const text of current().sent) {
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(
        LINK_DEFAULTS.maxDatagramBytes,
      );
    }
  });
});
