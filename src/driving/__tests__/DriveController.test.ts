import {ConnectionEvents} from '../../connection';
import {TypedEmitter} from '../../connection/emitter';
import {LocoInfo} from '../../protocol';
import {useLocoStore} from '../../store/locoStore';
import {
  DRIVE_CONFIRM_MS,
  DRIVE_RESEND_ATTEMPTS,
  DriveConnection,
  DriveController,
  FUNCTION_CONFIRM_MS,
  FUNCTION_RESEND_ATTEMPTS,
  FOREIGN_SOURCE,
  LOCO_INFO_ATTEMPTS,
  LOCO_INFO_RETRY_MS,
} from '../DriveController';
import {STOP_DOUBLE_TAP_WINDOW_MS} from '../globalStop';
import {LOCAL_CHANGE_HOLD_MS} from '../locoIntent';
import {SHARED_CONTROL_HOLD_MS} from '../sharedControl';

const report = (overrides: Partial<LocoInfo> = {}): LocoInfo => ({
  address: 3,
  busy: false,
  speedSteps: 128,
  forward: true,
  speed: 0,
  emergencyStop: false,
  doubleTraction: false,
  smartSearch: false,
  functions: new Array<boolean>(29).fill(false),
  ...overrides,
});

const setup = () => {
  const events = new TypedEmitter<ConnectionEvents>();
  const unwatch = jest.fn();
  const connection = {
    on: jest.fn((event, listener) => events.on(event, listener)),
    drive: jest.fn(),
    resendDrive: jest.fn(),
    setFunction: jest.fn(),
    resendFunctions: jest.fn(),
    emergencyStop: jest.fn(),
    emergencyStopLocos: jest.fn(),
    setTrackPower: jest.fn(),
    watchLocos: jest.fn(() => unwatch),
    requestLocoInfo: jest.fn(),
  } satisfies DriveConnection;
  let time = 10000;
  const clock = {
    now: () => time,
    advance: (ms: number) => {
      time += ms;
      jest.advanceTimersByTime(ms);
    },
  };
  const controller = new DriveController(connection, clock.now);
  controller.start();
  const live = (address = 3) => useLocoStore.getState().locos[address];
  const emitReport = (overrides: Partial<LocoInfo> = {}) => {
    events.emit('locoInfo', report(overrides));
  };
  return {connection, controller, clock, live, emitReport, unwatch, events};
};

describe('DriveController', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useLocoStore.setState({locos: {}});
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('subscribes once per loco and releases after the last watcher', () => {
    const {connection, controller, live, unwatch} = setup();
    const first = controller.watch(3);
    const second = controller.watch(3);
    expect(connection.watchLocos).toHaveBeenCalledTimes(1);
    expect(live()).toMatchObject({known: false, speed: 0, speedSteps: 128});

    first();
    first();
    expect(unwatch).not.toHaveBeenCalled();
    second();
    expect(unwatch).toHaveBeenCalledTimes(1);
    expect(live()).toBeUndefined();
  });

  it('keeps two throttles on the same loco in sync without double packets', () => {
    // Split screen with the same loco on both sides.
    const {connection, controller, live, emitReport} = setup();
    const left = controller.watch(3);
    const right = controller.watch(3);
    expect(connection.watchLocos).toHaveBeenCalledTimes(1);

    controller.setSpeed(3, 40);
    expect(connection.drive).toHaveBeenCalledTimes(1);
    // Both throttles read the same live state.
    emitReport({speed: 40});
    expect(live()?.speed).toBe(40);

    left();
    expect(live()?.speed).toBe(40);
    right();
    expect(live()).toBeUndefined();
  });

  it('drives several locos at once with their own speed and direction', () => {
    const {connection, controller, live} = setup();
    controller.watch(3);
    controller.watch(4, 28);
    controller.driveLocos([
      {address: 3, speed: 60, forward: true},
      {address: 4, speed: 99, forward: false},
    ]);
    expect(connection.drive).toHaveBeenCalledWith({
      address: 3,
      steps: 128,
      speed: 60,
      forward: true,
    });
    // Clamped to the 28-step range.
    expect(connection.drive).toHaveBeenCalledWith({
      address: 4,
      steps: 28,
      speed: 28,
      forward: false,
    });
    expect(live(4)).toMatchObject({speed: 28, forward: false});
  });

  it('emergency-stops several locos in one call', () => {
    const {connection, controller} = setup();
    controller.watch(3);
    controller.watch(4, 28);
    controller.emergencyStopLocos([3, 4, 5]);
    expect(connection.emergencyStopLocos).toHaveBeenCalledTimes(1);
    expect(connection.emergencyStopLocos).toHaveBeenCalledWith([
      {address: 3, steps: 128, forward: true},
      {address: 4, steps: 28, forward: true},
    ]);
  });

  it('shows reports from the central unit', () => {
    const {controller, live, emitReport} = setup();
    controller.watch(3);
    emitReport({speed: 42, forward: false});
    expect(live()).toMatchObject({known: true, speed: 42, forward: false});
  });

  it('ignores reports for locos not on screen', () => {
    const {live, emitReport} = setup();
    emitReport({address: 7, speed: 5});
    expect(live(7)).toBeUndefined();
  });

  it('drives with the configured speed steps and current direction', () => {
    const {connection, controller, emitReport} = setup();
    controller.watch(3, 28);
    emitReport({speedSteps: 28, forward: false});
    controller.setSpeed(3, 99);
    expect(connection.drive).toHaveBeenLastCalledWith({
      address: 3,
      steps: 28,
      speed: 28,
      forward: false,
    });
  });

  it('builds quick speed changes on the shown value', () => {
    const {controller, live} = setup();
    controller.watch(3);
    for (let tap = 0; tap < 3; tap++) {
      controller.setSpeed(3, (live()?.speed ?? 0) + 10);
    }
    expect(live()?.speed).toBe(30);
  });

  it('changes direction at the current speed', () => {
    const {connection, controller, emitReport} = setup();
    controller.watch(3);
    emitReport({speed: 20});
    controller.setDirection(3, false);
    expect(connection.drive).toHaveBeenLastCalledWith(
      expect.objectContaining({speed: 20, forward: false}),
    );
  });

  it('stops one loco, normally or as an emergency', () => {
    const {connection, controller, emitReport, live} = setup();
    controller.watch(3);
    emitReport({speed: 20, forward: false});
    controller.stopLoco(3);
    expect(connection.drive).toHaveBeenLastCalledWith(
      expect.objectContaining({speed: 0, forward: false}),
    );
    controller.emergencyStopLoco(3);
    expect(connection.emergencyStopLocos).toHaveBeenCalledWith([
      {address: 3, steps: 128, forward: false},
    ]);
    expect(live()).toMatchObject({speed: 0, emergencyStop: true});
  });

  it('switches functions explicitly on and off', () => {
    const {connection, controller, live} = setup();
    controller.watch(3);
    controller.setFunction(3, 0, true);
    expect(connection.setFunction).toHaveBeenCalledWith(3, 0, true);
    expect(live()?.functions[0]).toBe(true);
  });

  it('follows the global STOP mode and double tap', () => {
    const {connection, controller, clock, live, emitReport} = setup();
    controller.watch(3);
    emitReport({speed: 50});

    expect(controller.globalStop('emergencyStopThenPowerOff')).toBe(
      'emergencyStop',
    );
    expect(connection.emergencyStop).toHaveBeenCalledTimes(1);
    // The loco display keeps following the central unit's reports.
    expect(live()).toMatchObject({speed: 50, emergencyStop: false});

    clock.advance(STOP_DOUBLE_TAP_WINDOW_MS - 100);
    expect(controller.globalStop('emergencyStopThenPowerOff')).toBe('powerOff');
    expect(connection.setTrackPower).toHaveBeenCalledWith(false);
    expect(connection.emergencyStop).toHaveBeenCalledTimes(1);
  });

  it('powers off on a quick second tap in STOP place, resumes on a later one', () => {
    const {controller, connection, clock} = setup();
    controller.globalStop('emergencyStopThenPowerOff');
    // The second tap of a double tap lands on the status in STOP's place.
    clock.advance(300);
    expect(controller.restoreOrStop('emergencyStopThenPowerOff')).toBe(
      'powerOff',
    );
    expect(connection.setTrackPower).toHaveBeenLastCalledWith(false);
    // A separate tap later resumes.
    clock.advance(STOP_DOUBLE_TAP_WINDOW_MS + 1);
    expect(controller.restoreOrStop('emergencyStopThenPowerOff')).toBe(
      'restore',
    );
    expect(connection.setTrackPower).toHaveBeenLastCalledWith(true);
  });

  it('resumes from a single STOP once the double-tap window has passed', () => {
    const {controller, connection, clock} = setup();
    controller.globalStop('emergencyStopThenPowerOff');
    clock.advance(STOP_DOUBLE_TAP_WINDOW_MS + 1);
    expect(controller.restoreOrStop('emergencyStopThenPowerOff')).toBe(
      'restore',
    );
    expect(connection.setTrackPower).toHaveBeenCalledWith(true);
    expect(connection.setTrackPower).not.toHaveBeenCalledWith(false);
  });

  it('lets the report win once the user stops changing things', () => {
    const {controller, clock, live, emitReport} = setup();
    controller.watch(3);
    controller.setSpeed(3, 30);
    emitReport({speed: 10});
    expect(live()?.speed).toBe(30);
    clock.advance(LOCAL_CHANGE_HOLD_MS);
    emitReport({speed: 10});
    expect(live()?.speed).toBe(10);
  });

  it('drops an unconfirmed change after the hold time, even without a report', () => {
    // E.g. a central unit that silently ignores LAN_X_SET_LOCO_E_STOP.
    const {controller, clock, live, emitReport} = setup();
    controller.watch(3);
    emitReport({speed: 126});
    controller.emergencyStopLoco(3);
    expect(live()).toMatchObject({speed: 0, emergencyStop: true});
    clock.advance(LOCAL_CHANGE_HOLD_MS);
    expect(live()).toMatchObject({speed: 126, emergencyStop: false});
  });

  it('shows defaults again if a change is never confirmed and nothing was reported', () => {
    const {controller, clock, live} = setup();
    controller.watch(3);
    controller.setSpeed(3, 40);
    expect(live()?.speed).toBe(40);
    clock.advance(LOCAL_CHANGE_HOLD_MS);
    expect(live()).toMatchObject({known: false, speed: 0});
  });

  describe('unconfirmed drive commands', () => {
    it('sends a lost command again until the central unit reports it', () => {
      // Braking to a stop: the reply to step 1 arrives, the final 0 is lost.
      const {connection, controller, clock, live, emitReport} = setup();
      controller.watch(3);
      emitReport({speed: 2});
      controller.setSpeed(3, 1);
      controller.setSpeed(3, 0);
      emitReport({speed: 1});
      expect(live()?.shared).toBe(false);

      clock.advance(DRIVE_CONFIRM_MS);
      expect(connection.resendDrive).toHaveBeenCalledWith({
        address: 3,
        steps: 128,
        speed: 0,
        forward: true,
      });
      emitReport({speed: 0});
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).toHaveBeenCalledTimes(1);
      expect(live()).toMatchObject({speed: 0, shared: false});
    });

    it('does not resend a confirmed command', () => {
      const {connection, controller, clock, emitReport} = setup();
      controller.watch(3);
      controller.setSpeed(3, 20);
      emitReport({speed: 20});
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });

    it('gives up after a few attempts', () => {
      const {connection, controller, clock} = setup();
      controller.watch(3);
      controller.setSpeed(3, 20);
      clock.advance(DRIVE_CONFIRM_MS * (DRIVE_RESEND_ATTEMPTS + 3));
      expect(connection.resendDrive).toHaveBeenCalledTimes(
        DRIVE_RESEND_ATTEMPTS,
      );
    });

    it.each([
      [
        'a global STOP',
        (controller: DriveController) =>
          controller.globalStop('emergencyStopThenPowerOff'),
      ],
      [
        'a loco STOP',
        (controller: DriveController) => {
          controller.emergencyStopLoco(3);
        },
      ],
    ])('never resends after %s', (_name, stop) => {
      const {connection, controller, clock} = setup();
      controller.watch(3);
      controller.setSpeed(3, 20);
      stop(controller);
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });

    it('never resends once the track is stopped or the connection changes', () => {
      const {connection, controller, clock, events} = setup();
      controller.watch(3);
      controller.setSpeed(3, 20);
      events.emit('trackStatus', 'emergencyStop');
      controller.setSpeed(3, 30);
      events.emit('state', 'reconnecting');
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });

    it('lets another controller win at once, without resending', () => {
      const {connection, controller, clock, live, emitReport} = setup();
      controller.watch(3);
      emitReport({speed: 10});
      controller.setSpeed(3, 30);
      emitReport({speed: 55});
      expect(live()).toMatchObject({speed: 55, shared: true});
      expect(live()?.foreignDriveAt).toBeGreaterThan(0);
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });

    it('does not resend after another device stops the loco', () => {
      const {connection, controller, clock, emitReport} = setup();
      controller.watch(3);
      emitReport({speed: 10});
      controller.setSpeed(3, 30);
      emitReport({speed: 0, emergencyStop: true});
      clock.advance(DRIVE_CONFIRM_MS * 5);
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });
  });

  it('flags another controller and clears the flag later', () => {
    const {controller, clock, live, emitReport} = setup();
    controller.watch(3);
    emitReport();
    controller.setSpeed(3, 10);
    emitReport({speed: 10});
    expect(live()?.shared).toBe(false);

    emitReport({speed: 60});
    expect(live()?.shared).toBe(true);
    clock.advance(SHARED_CONTROL_HOLD_MS);
    expect(live()?.shared).toBe(false);
  });

  describe('unconfirmed function commands', () => {
    const functions = (on: number[]) => {
      const list = new Array<boolean>(29).fill(false);
      on.forEach((index) => (list[index] = true));
      return list;
    };

    it('sends a lost command again and shows it meanwhile', () => {
      const {connection, controller, clock, live, emitReport} = setup();
      controller.watch(3);
      emitReport();
      controller.setFunction(3, 1, true);
      // A stale report (from before the command) does not flip the button.
      emitReport();
      expect(live()?.functions[1]).toBe(true);

      clock.advance(FUNCTION_CONFIRM_MS);
      expect(connection.resendFunctions).toHaveBeenCalledWith(3, [
        {index: 1, on: true},
      ]);
      emitReport({functions: functions([1])});
      clock.advance(FUNCTION_CONFIRM_MS * 5);
      expect(connection.resendFunctions).toHaveBeenCalledTimes(1);
      expect(live()).toMatchObject({shared: false});
      expect(live()?.functions[1]).toBe(true);
    });

    it('does not resend a confirmed command', () => {
      const {connection, controller, clock, emitReport} = setup();
      controller.watch(3);
      controller.setFunction(3, 0, true);
      emitReport({functions: functions([0])});
      clock.advance(FUNCTION_CONFIRM_MS * 5);
      expect(connection.resendFunctions).not.toHaveBeenCalled();
    });

    it('gives up after a few attempts and shows the report again', () => {
      const {connection, controller, clock, live, emitReport} = setup();
      controller.watch(3);
      emitReport();
      controller.setFunction(3, 2, true);
      clock.advance(FUNCTION_CONFIRM_MS * (FUNCTION_RESEND_ATTEMPTS + 3));
      expect(connection.resendFunctions).toHaveBeenCalledTimes(
        FUNCTION_RESEND_ATTEMPTS,
      );
      expect(live()?.functions[2]).toBe(false);
    });

    it('resends only the latest value of each function', () => {
      const {connection, controller, clock, emitReport} = setup();
      controller.watch(3);
      emitReport();
      controller.setFunction(3, 4, true);
      controller.setFunction(3, 4, false);
      controller.setFunction(3, 5, true);
      clock.advance(FUNCTION_CONFIRM_MS);
      expect(connection.resendFunctions).toHaveBeenCalledWith(3, [
        {index: 4, on: false},
        {index: 5, on: true},
      ]);
    });
  });

  describe('speed set while the track is stopped', () => {
    it.each(['emergencyStop', 'powerOff', 'shortCircuit'] as const)(
      'is shown during %s and sent again when the track is restored',
      (status) => {
        const {connection, controller, clock, live, events, emitReport} =
          setup();
        controller.watch(3);
        emitReport({speed: 40});
        events.emit('trackStatus', status);
        controller.setSpeed(3, 10);
        // The central unit answers with the old speed, or not at all.
        emitReport({speed: 40});
        clock.advance(LOCAL_CHANGE_HOLD_MS * 3);
        expect(live()?.speed).toBe(10);
        expect(connection.resendDrive).not.toHaveBeenCalledWith(
          expect.objectContaining({speed: 40}),
        );

        connection.resendDrive.mockClear();
        events.emit('trackStatus', 'normal');
        expect(connection.resendDrive).toHaveBeenCalledWith({
          address: 3,
          steps: 128,
          speed: 10,
          forward: true,
        });
        expect(live()?.speed).toBe(10);
        emitReport({speed: 10});
        clock.advance(DRIVE_CONFIRM_MS * 5);
        expect(connection.resendDrive).toHaveBeenCalledTimes(1);
        expect(live()?.speed).toBe(10);
      },
    );

    it('keeps the speed through a short circuit followed by power off', () => {
      const {connection, controller, live, events} = setup();
      controller.watch(3);
      events.emit('trackStatus', 'shortCircuit');
      controller.setSpeed(3, 0);
      events.emit('trackStatus', 'powerOff');
      expect(live()?.speed).toBe(0);
      events.emit('trackStatus', 'normal');
      expect(connection.resendDrive).toHaveBeenCalledWith(
        expect.objectContaining({speed: 0}),
      );
    });

    it('does not resend speeds set before the stop', () => {
      const {connection, controller, events} = setup();
      controller.watch(3);
      controller.setSpeed(3, 30);
      events.emit('trackStatus', 'emergencyStop');
      events.emit('trackStatus', 'normal');
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });

    it('is dropped by a loco STOP, another controller or a connection change', () => {
      const {connection, controller, live, events, emitReport} = setup();
      controller.watch(3);
      emitReport({speed: 40});
      events.emit('trackStatus', 'powerOff');

      controller.setSpeed(3, 10);
      controller.emergencyStopLoco(3);
      events.emit('trackStatus', 'normal');
      expect(connection.resendDrive).not.toHaveBeenCalled();

      events.emit('trackStatus', 'powerOff');
      controller.setSpeed(3, 10);
      emitReport({speed: 70});
      expect(live()?.speed).toBe(70);
      events.emit('trackStatus', 'normal');
      expect(connection.resendDrive).not.toHaveBeenCalled();

      events.emit('trackStatus', 'powerOff');
      controller.setSpeed(3, 10);
      events.emit('state', 'reconnecting');
      events.emit('trackStatus', 'normal');
      expect(connection.resendDrive).not.toHaveBeenCalled();
    });
  });

  describe('state of a loco put on screen', () => {
    it('asks again until the central unit answers', () => {
      const {connection, controller, clock, emitReport} = setup();
      controller.watch(3);
      clock.advance(LOCO_INFO_RETRY_MS);
      expect(connection.requestLocoInfo).toHaveBeenCalledWith([3]);
      emitReport({speed: 20});
      clock.advance(LOCO_INFO_RETRY_MS * 10);
      expect(connection.requestLocoInfo).toHaveBeenCalledTimes(1);
    });

    it('gives up after a few attempts and tries again after reconnecting', () => {
      const {connection, controller, clock, events} = setup();
      controller.watch(3);
      clock.advance(LOCO_INFO_RETRY_MS * (LOCO_INFO_ATTEMPTS + 3));
      expect(connection.requestLocoInfo).toHaveBeenCalledTimes(
        LOCO_INFO_ATTEMPTS,
      );
      events.emit('state', 'connected');
      clock.advance(LOCO_INFO_RETRY_MS);
      expect(connection.requestLocoInfo).toHaveBeenCalledTimes(
        LOCO_INFO_ATTEMPTS + 1,
      );
    });

    it('shows what it had last time until the central unit answers', () => {
      const {connection, controller, live, emitReport} = setup();
      const functions = new Array<boolean>(29).fill(false);
      functions[0] = true;
      const first = controller.watch(3);
      emitReport({speed: 30, forward: false, functions});
      first();

      controller.watch(3);
      expect(live()).toMatchObject({known: false, speed: 30, forward: false});
      expect(live()?.functions[0]).toBe(true);
      // Driving before the answer keeps the remembered direction.
      controller.setSpeed(3, 40);
      expect(connection.drive).toHaveBeenLastCalledWith(
        expect.objectContaining({speed: 40, forward: false}),
      );
      emitReport({speed: 40, forward: true});
      expect(live()).toMatchObject({known: true, forward: true});
    });
  });

  it('counts drive commands per throttle and for other controllers', () => {
    const {controller, live, emitReport} = setup();
    controller.watch(3);
    emitReport();
    controller.driveLocos([{address: 3, speed: 10, forward: true}], 'left');
    controller.driveLocos([{address: 3, speed: 20, forward: true}], 'right');
    controller.driveLocos([{address: 3, speed: 30, forward: true}], 'right');
    expect(live()?.drivenBy).toEqual({left: 1, right: 2});
    emitReport({speed: 90});
    expect(live()?.drivenBy).toEqual({left: 1, right: 2, [FOREIGN_SOURCE]: 1});
  });
});
