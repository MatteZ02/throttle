import {ConnectionManager} from '../../connection';
import {FakeTransport} from '../../connection/testUtils/fakeTransport';
import {DriveController} from '../../driving/DriveController';
import {emptyDetails, Loco} from '../../library/types';
import {useLibraryStore} from '../../store/libraryStore';
import {
  EMPTY_LEVER_VIEW,
  OFF_STATUS,
  useLinkStore,
} from '../../store/linkStore';
import {useLocoStore} from '../../store/locoStore';
import {useSettingsStore} from '../../store/settingsStore';
import {DEFAULT_LINK_SETTINGS, LinkSettings} from '../linkSettings';
import {LinkService} from '../LinkService';
import {fakeLeverSetup} from '../testUtils/fakeLinkTransport';

jest.mock('expo-sqlite/kv-store', () =>
  jest.requireActual('../../store/testUtils/memoryKvStore'),
);

const STATUS_NORMAL = '08 00 40 00 62 22 00 40';
const FLAGS_BASIC = '08 00 51 00 01 00 00 00';
// Loco 3, 128 steps, with a track-power broadcast.
const LOCO_INFO_3 = '0E 00 40 00 EF 00 03 04 C1 12 01 01 80 BB';
const BC_STOPPED = '07 00 40 00 81 00 81';
const BC_POWER_ON = '07 00 40 00 61 01 60';

const LOCO: Loco = {
  id: 1,
  name: 'Re 4/4 II',
  address: 3,
  speedSteps: 128,
  maxSpeed: 140,
  speedDisplay: 'kmh',
  acceleration: 5,
  braking: 5,
  photo: null,
  notes: '',
  details: emptyDetails(),
  functions: [],
  speedTimes: [],
};

const DEVICE_ID = 'thr-mx0uswjr-cqo01wyx07jw';

const resetStores = (link: Partial<LinkSettings>) => {
  useSettingsStore.setState({
    deviceId: DEVICE_ID,
    throttles: [{kind: 'library', locoId: 1}, {kind: 'none'}],
    link: {...DEFAULT_LINK_SETTINGS, ...link},
  });
  useLibraryStore.setState({
    loaded: true,
    locos: [LOCO],
    consists: [],
    order: [{kind: 'loco', id: 1}],
  });
  useLocoStore.setState({locos: {}});
  useLinkStore.setState({
    status: OFF_STATUS,
    ...EMPTY_LEVER_VIEW,
    choices: [null, null],
    log: [],
  });
};

const settle = () => jest.advanceTimersByTimeAsync(0);

const ON: Partial<LinkSettings> = {enabled: true, host: '192.168.0.50'};

const startService = (link: Partial<LinkSettings>) => {
  resetStores(link);
  const fake = fakeLeverSetup({now: () => Date.now()});
  fake.lever.start();
  const service = new LinkService(fake.createTransport, '0.3.0');
  service.start();
  return {...fake, service};
};

beforeEach(() => {
  jest.useFakeTimers({now: Date.UTC(2026, 10, 29, 12)});
});

afterEach(() => {
  jest.useRealTimers();
});

describe('LinkService', () => {
  it('opens no socket while the link is off (the default)', async () => {
    const {transports, service} = startService({});
    await settle();
    expect(transports).toHaveLength(0);
    useSettingsStore.setState({
      link: {...DEFAULT_LINK_SETTINGS, enabled: true},
    });
    await settle();
    // Enabled but no IP: still nothing.
    expect(transports).toHaveLength(0);
    service.stop();
  });

  it('connects when enabled with an IP, and shows Lever’s view', async () => {
    const {service, lever} = startService(ON);
    await settle();
    expect(useLinkStore.getState().status.state).toBe('connected');
    expect(useLinkStore.getState().lines?.list).toHaveLength(3);
    // A loco on screen: declared, and Lever's strip arrives.
    useLocoStore.setState({
      locos: {
        3: {
          known: true,
          speedSteps: 128,
          speed: 20,
          emergencyStop: false,
          forward: true,
          functions: [false],
          shared: false,
          foreignDriveAt: 0,
          pending: false,
        },
      },
    });
    jest.advanceTimersByTime(2000);
    expect(lever.strips.get(3)).toMatchObject({deviceId: DEVICE_ID});
    expect(useLinkStore.getState().strips[3]).toMatchObject({address: 3});
    service.stop();
    expect(useLinkStore.getState().status.state).toBe('off');
  });

  it('sends the chosen line reliably and Lever’s status for it arrives', async () => {
    const {service, lever} = startService(ON);
    useLocoStore.setState({
      locos: {
        3: {
          known: true,
          speedSteps: 128,
          speed: 0,
          emergencyStop: false,
          forward: true,
          functions: [],
          shared: false,
          foreignDriveAt: 0,
          pending: false,
        },
      },
    });
    await settle();
    service.chooseLine(0, {lineId: 'line-pun'});
    expect(lever.strips.get(3)?.line).toEqual({lineId: 'line-pun'});
    jest.advanceTimersByTime(2000);
    expect(
      useLinkStore.getState().lineStatus['line-pun|']?.passages,
    ).toHaveLength(2);
    service.stop();
  });

  it('clears Lever’s view when the link is switched off', async () => {
    const {service} = startService(ON);
    await settle();
    expect(useLinkStore.getState().lines).not.toBeNull();
    useSettingsStore.setState({link: {...DEFAULT_LINK_SETTINGS}});
    expect(useLinkStore.getState().lines).toBeNull();
    expect(useLinkStore.getState().status.state).toBe('off');
    service.stop();
  });

  it('records raw link messages only while the protocol log is on', async () => {
    const {service} = startService(ON);
    await settle();
    expect(useLinkStore.getState().log).toEqual([]);
    service.setLogging(true);
    jest.advanceTimersByTime(3000);
    const log = useLinkStore.getState().log;
    expect(log.some((entry) => entry.direction === 'out')).toBe(true);
    expect(log.some((entry) => entry.text.includes('"t":"welcome"'))).toBe(
      true,
    );
    service.setLogging(false);
    expect(useLinkStore.getState().log).toEqual([]);
    service.stop();
  });
});

// Ground rule 2 (contract section 2): the link never causes a single extra
// central-unit datagram. The same driving script runs with the link off and
// on in several states; the central unit must see identical traffic.
describe('central-unit traffic with and without the link', () => {
  type Variant = 'off' | 'answering' | 'silent' | 'garbage' | 'restarting';

  const run = async (variant: Variant): Promise<string[]> => {
    resetStores(variant === 'off' ? {} : ON);
    const central: FakeTransport[] = [];
    const manager = new ConnectionManager({
      createTransport: () => {
        const transport = new FakeTransport();
        central.push(transport);
        return transport;
      },
    });
    const controller = new DriveController(manager);
    controller.start();
    const fake = fakeLeverSetup({now: () => Date.now()});
    if (variant === 'silent') {
      fake.lever.silent = true;
    }
    fake.lever.start();
    const service = new LinkService(fake.createTransport, '0.3.0');
    service.start();

    manager.connect('192.168.0.111');
    await settle();
    const unit = () => central[central.length - 1];
    unit().receive(STATUS_NORMAL);
    unit().receive(FLAGS_BASIC);

    // A throttle shows loco 3 and drives it.
    const unwatch = controller.watch(3, 128);
    unit().receive(LOCO_INFO_3);
    await jest.advanceTimersByTimeAsync(500);
    controller.driveLocos([{address: 3, speed: 40, forward: true}]);
    await jest.advanceTimersByTimeAsync(300);
    controller.setFunction(3, 1, true);
    if (variant === 'garbage') {
      fake.lever.sendGarbage();
    }
    await jest.advanceTimersByTimeAsync(700);
    service.chooseLine(0, {lineId: 'line-pun'});
    if (variant === 'restarting') {
      fake.lever.restart();
    }
    controller.driveLocos([{address: 3, speed: 80, forward: false}]);
    await jest.advanceTimersByTimeAsync(5000);
    controller.globalStop('emergencyStopThenPowerOff');
    unit().receive(BC_STOPPED);
    await jest.advanceTimersByTimeAsync(2000);
    controller.setTrackPower(true);
    unit().receive(BC_POWER_ON);
    // Long enough for status checks and the link's lease, backoff and loss.
    await jest.advanceTimersByTimeAsync(60000);
    unwatch();
    await jest.advanceTimersByTimeAsync(1000);

    service.stop();
    fake.lever.stop();
    controller.stop();
    manager.dispose();
    if (variant !== 'off') {
      // The link really ran alongside.
      expect(fake.transports.length).toBeGreaterThan(0);
      expect(fake.current().sentOf('hello').length).toBeGreaterThan(0);
    }
    return central.flatMap((transport) => transport.sent);
  };

  it('is identical with the link off and on', async () => {
    const off = await run('off');
    expect(off.length).toBeGreaterThan(10);
    for (const variant of [
      'answering',
      'silent',
      'garbage',
      'restarting',
    ] as const) {
      expect({variant, traffic: await run(variant)}).toEqual({
        variant,
        traffic: off,
      });
    }
  });
});
