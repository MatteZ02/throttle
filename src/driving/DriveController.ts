import {ConnectionManager, TrackStatus} from '../connection';
import {
  DEFAULT_SPEED_STEPS,
  LocoInfo,
  maxSpeedStep,
  SpeedSteps,
} from '../protocol';
import {LiveLoco, useLocoStore} from '../store/locoStore';
import {GlobalStopTapper, StopAction, StopMode} from './globalStop';
import {
  applyChange,
  displayedLoco,
  emptyIntent,
  LOCAL_CHANGE_HOLD_MS,
  LocoChange,
  LocoIntent,
  reconcileIntent,
} from './locoIntent';
import {SharedControlDetector} from './sharedControl';

// The parts of ConnectionManager that driving needs; tests pass a fake.
export type DriveConnection = Pick<
  ConnectionManager,
  | 'on'
  | 'drive'
  | 'resendDrive'
  | 'setFunction'
  | 'resendFunctions'
  | 'emergencyStop'
  | 'emergencyStopLocos'
  | 'setTrackPower'
  | 'watchLocos'
  | 'requestLocoInfo'
>;

// A drive command not confirmed by LAN_X_LOCO_INFO within this time is sent
// again with a request for the loco's state, at most DRIVE_RESEND_ATTEMPTS
// times. On a busy Wi-Fi a command or its reply is easily lost; without this
// the last step of a stop could be lost and the loco keep creeping.
export const DRIVE_CONFIRM_MS = 500;
export const DRIVE_RESEND_ATTEMPTS = 3;
// Function commands are confirmed the same way, with the same timing.
export const FUNCTION_CONFIRM_MS = DRIVE_CONFIRM_MS;
export const FUNCTION_RESEND_ATTEMPTS = DRIVE_RESEND_ATTEMPTS;

// The state of a loco just put on screen is asked for again at this
// interval until the central unit answers, at most LOCO_INFO_ATTEMPTS times:
// on a busy layout the request or the reply is easily lost, and until then
// the throttle cannot show the loco's direction.
export const LOCO_INFO_RETRY_MS = 1000;
export const LOCO_INFO_ATTEMPTS = 5;

// Who sent a drive command: a throttle's id, or this for another controller.
export const FOREIGN_SOURCE = 'foreign';
const DEFAULT_SOURCE = 'app';

// Track states in which the speed slider still sets speeds (decided by the
// user): the central unit keeps each loco's speed through them, so the loco
// runs at the set speed once the track is restored.
const STOPPED_TRACK: TrackStatus[] = [
  'emergencyStop',
  'powerOff',
  'shortCircuit',
];

type WatchedLoco = {
  watchers: number;
  steps: SpeedSteps;
  report: LocoInfo | null;
  // The last report from when this loco was last on screen in this session:
  // shown (as not yet confirmed) until the central unit answers.
  remembered: LocoInfo | null;
  // Repeats the first LAN_X_GET_LOCO_INFO until a report arrives.
  infoTimer: ReturnType<typeof setTimeout> | null;
  infoAttempts: number;
  // Per source (throttle id or FOREIGN_SOURCE), a count of its drive
  // commands: a throttle sees whether anyone else drove the loco.
  drivenBy: Record<string, number>;
  intent: LocoIntent;
  // Ends the hold of pending changes even if no report arrives.
  intentTimer: ReturnType<typeof setTimeout> | null;
  sharedTimer: ReturnType<typeof setTimeout> | null;
  // The latest drive command, until a report shows it.
  confirm: {speed: number; forward: boolean; resends: number} | null;
  confirmTimer: ReturnType<typeof setTimeout> | null;
  // Speed and direction set while the track is stopped. Shown until the
  // track is restored and sent again then, whatever the central unit
  // reported during the stop (it may ignore or not answer drive commands
  // while the track is off).
  held: {speed: number; forward: boolean} | null;
  // Function commands not yet shown by LAN_X_LOCO_INFO, by function index.
  functionConfirms: Map<number, {on: boolean; resends: number}>;
  functionTimer: ReturnType<typeof setTimeout> | null;
  // When another controller last changed speed or direction (0 = never).
  foreignDriveAt: number;
  unwatch: () => void;
};

// Everything a throttle does goes through here. Keeps the live state of the
// locos on screen in useLocoStore: the central unit's reports, overlaid with
// the user's not yet confirmed changes, plus the shared-control flag.
export class DriveController {
  private readonly locos = new Map<number, WatchedLoco>();
  private readonly shared = new SharedControlDetector();
  private readonly stopTapper: GlobalStopTapper;
  private trackStopped = false;
  // The last report of each loco taken off screen, for this session.
  private readonly remembered = new Map<number, LocoInfo>();
  private unsubscribe: (() => void)[] = [];

  constructor(
    private readonly connection: DriveConnection,
    private readonly now: () => number = Date.now,
  ) {
    this.stopTapper = new GlobalStopTapper(now);
  }

  start(): void {
    if (this.unsubscribe.length > 0) {
      return;
    }
    this.unsubscribe = [
      this.connection.on('locoInfo', (report) => {
        this.handleReport(report);
      }),
      // A stop, power off or lost connection ends every unconfirmed drive
      // command: it must never be sent again afterwards.
      this.connection.on('trackStatus', (status) => {
        if (status !== 'normal') {
          this.clearAllConfirms();
        }
        if (status === 'normal') {
          this.resumeHeld();
        } else if (!STOPPED_TRACK.includes(status)) {
          this.dropHeld();
        }
        this.trackStopped = STOPPED_TRACK.includes(status);
      }),
      this.connection.on('state', (state) => {
        if (state === 'connected') {
          for (const [address, loco] of this.locos) {
            if (loco.report === null) {
              loco.infoAttempts = 0;
              this.scheduleInfoRetry(address, loco);
            }
          }
        }
        this.clearAllConfirms();
        this.dropHeld();
        for (const loco of this.locos.values()) {
          this.clearFunctionConfirms(loco);
        }
      }),
    ];
  }

  stop(): void {
    this.unsubscribe.forEach((unsubscribe) => {
      unsubscribe();
    });
    this.unsubscribe = [];
    for (const address of [...this.locos.keys()]) {
      this.release(address);
    }
  }

  // Shows a loco on screen: subscribes to its live info. Returns a function
  // that ends this watch. `steps` is the loco's configured speed-step mode.
  watch(address: number, steps: SpeedSteps = DEFAULT_SPEED_STEPS): () => void {
    let loco = this.locos.get(address);
    if (loco === undefined) {
      loco = {
        watchers: 0,
        steps,
        report: null,
        remembered: this.remembered.get(address) ?? null,
        infoTimer: null,
        infoAttempts: 0,
        drivenBy: {},
        intent: emptyIntent(),
        intentTimer: null,
        sharedTimer: null,
        confirm: null,
        confirmTimer: null,
        held: null,
        functionConfirms: new Map(),
        functionTimer: null,
        foreignDriveAt: 0,
        unwatch: this.connection.watchLocos([address]),
      };
      this.locos.set(address, loco);
      this.scheduleInfoRetry(address, loco);
    }
    loco.watchers++;
    loco.steps = steps;
    this.publish(address);
    let active = true;
    return () => {
      if (active) {
        active = false;
        const current = this.locos.get(address);
        if (current !== undefined && --current.watchers === 0) {
          this.release(address);
        }
      }
    };
  }

  setSpeedSteps(address: number, steps: SpeedSteps): void {
    const loco = this.locos.get(address);
    if (loco !== undefined) {
      loco.steps = steps;
    }
  }

  setSpeed(address: number, speed: number): void {
    const loco = this.locos.get(address);
    if (loco === undefined) {
      return;
    }
    const clamped = Math.max(
      0,
      Math.min(maxSpeedStep(loco.steps), Math.round(speed)),
    );
    const {forward} = this.shown(loco);
    this.sendDrive(
      address,
      loco,
      {kind: 'speed', speed: clamped},
      clamped,
      forward,
    );
  }

  setDirection(address: number, forward: boolean): void {
    const loco = this.locos.get(address);
    if (loco === undefined) {
      return;
    }
    const shown = this.shown(loco);
    const speed = shown.emergencyStop ? 0 : shown.speed;
    this.sendDrive(address, loco, {kind: 'direction', forward}, speed, forward);
  }

  // Normal stop: speed 0, the decoder brakes with its configured momentum.
  stopLoco(address: number): void {
    this.setSpeed(address, 0);
  }

  // Immediate stop of one loco, ignoring momentum.
  emergencyStopLoco(address: number): void {
    this.emergencyStopLocos([address]);
  }

  // Immediate stop of several locos (all members of a consist) in one
  // datagram, ignoring speed differences (brief §6.7).
  emergencyStopLocos(addresses: number[]): void {
    const targets = addresses.flatMap((address) => {
      const loco = this.locos.get(address);
      if (loco === undefined) {
        return [];
      }
      const {forward} = this.shown(loco);
      this.clearConfirm(loco);
      loco.held = null;
      this.shared.noteEmergencyStop(address, forward, this.now());
      this.change(address, loco, {kind: 'emergencyStop'});
      return [{address, steps: loco.steps, forward}];
    });
    if (targets.length > 0) {
      this.connection.emergencyStopLocos(targets);
    }
  }

  // Sets speed and direction of several locos at once (a consist). The drive
  // throttle sends them in the same datagram.
  // `source` names the throttle that drives, so that another throttle on
  // this device driving the same loco can be told apart.
  driveLocos(
    drives: {address: number; speed: number; forward: boolean}[],
    source: string = DEFAULT_SOURCE,
  ) {
    for (const {address, speed, forward} of drives) {
      const loco = this.locos.get(address);
      if (loco === undefined) {
        continue;
      }
      const clamped = Math.max(
        0,
        Math.min(maxSpeedStep(loco.steps), Math.round(speed)),
      );
      loco.intent = applyChange(
        loco.intent,
        {kind: 'direction', forward},
        this.now(),
      );
      this.sendDrive(
        address,
        loco,
        {kind: 'speed', speed: clamped},
        clamped,
        forward,
        source,
      );
    }
  }

  setFunction(address: number, index: number, on: boolean): void {
    const loco = this.locos.get(address);
    if (loco === undefined) {
      return;
    }
    this.shared.noteFunction(address, index, on, this.now());
    loco.functionConfirms.set(index, {on, resends: 0});
    this.change(address, loco, {kind: 'function', index, on});
    this.connection.setFunction(address, index, on);
    this.scheduleFunctionConfirm(address, loco);
  }

  // A tap on the global STOP control. Acts immediately and returns what was
  // done, so the UI can give matching feedback.
  globalStop(mode: StopMode): StopAction {
    const action = this.stopTapper.tap(mode);
    this.clearAllConfirms();
    // Loco displays are not changed here: the track status chip shows the
    // stop, and the connection asks for the locos' state afterwards, so the
    // screen shows what the central unit actually holds.
    if (action === 'emergencyStop') {
      this.connection.emergencyStop();
    } else {
      this.connection.setTrackPower(false);
    }
    return action;
  }

  setTrackPower(on: boolean): void {
    this.connection.setTrackPower(on);
  }

  // A tap on the track status shown in STOP's place: restores the track,
  // unless STOP was tapped just before, in which case it is another STOP tap.
  restoreOrStop(mode: StopMode): StopAction | 'restore' {
    if (this.stopTapper.restoreAllowed()) {
      this.connection.setTrackPower(true);
      return 'restore';
    }
    return this.globalStop(mode);
  }

  private sendDrive(
    address: number,
    loco: WatchedLoco,
    change: LocoChange,
    speed: number,
    forward: boolean,
    source: string = DEFAULT_SOURCE,
  ): void {
    this.shared.noteDrive(address, speed, forward, this.now());
    this.countDrive(loco, source);
    if (this.trackStopped) {
      loco.held = {speed, forward};
    }
    this.change(address, loco, change);
    this.connection.drive({address, steps: loco.steps, speed, forward});
    loco.confirm = {speed, forward, resends: 0};
    this.scheduleConfirm(address, loco);
  }

  private scheduleConfirm(address: number, loco: WatchedLoco): void {
    if (loco.confirmTimer !== null) {
      clearTimeout(loco.confirmTimer);
    }
    loco.confirmTimer = setTimeout(() => {
      loco.confirmTimer = null;
      const pending = loco.confirm;
      if (pending === null) {
        return;
      }
      if (pending.resends >= DRIVE_RESEND_ATTEMPTS) {
        loco.confirm = null;
        return;
      }
      pending.resends++;
      this.shared.noteDrive(
        address,
        pending.speed,
        pending.forward,
        this.now(),
      );
      this.connection.resendDrive({
        address,
        steps: loco.steps,
        speed: pending.speed,
        forward: pending.forward,
      });
      this.scheduleConfirm(address, loco);
    }, DRIVE_CONFIRM_MS);
  }

  // Function commands not shown by a report within FUNCTION_CONFIRM_MS are
  // sent again with a request for the loco's state, at most
  // FUNCTION_RESEND_ATTEMPTS times. Until then the throttle shows the user's
  // value, so a late or stale report does not make the button flicker.
  private scheduleFunctionConfirm(address: number, loco: WatchedLoco): void {
    if (loco.functionTimer !== null) {
      clearTimeout(loco.functionTimer);
    }
    loco.functionTimer = setTimeout(() => {
      loco.functionTimer = null;
      const resend: {index: number; on: boolean}[] = [];
      for (const [index, pending] of loco.functionConfirms) {
        if (pending.resends >= FUNCTION_RESEND_ATTEMPTS) {
          loco.functionConfirms.delete(index);
          continue;
        }
        pending.resends++;
        this.shared.noteFunction(address, index, pending.on, this.now());
        resend.push({index, on: pending.on});
      }
      if (resend.length > 0) {
        this.connection.resendFunctions(address, resend);
        this.scheduleFunctionConfirm(address, loco);
      }
      this.publish(address);
    }, FUNCTION_CONFIRM_MS);
  }

  private countDrive(loco: WatchedLoco, source: string): void {
    loco.drivenBy = {
      ...loco.drivenBy,
      [source]: (loco.drivenBy[source] ?? 0) + 1,
    };
  }

  // The loco's state without pending changes: the report, or until the first
  // one arrives, what was remembered from the last time on screen.
  private base(loco: WatchedLoco): LocoInfo | null {
    return loco.report ?? loco.remembered;
  }

  private shown(loco: WatchedLoco) {
    return displayedLoco(this.base(loco), loco.intent);
  }

  private scheduleInfoRetry(address: number, loco: WatchedLoco): void {
    if (loco.infoTimer !== null) {
      clearTimeout(loco.infoTimer);
    }
    loco.infoTimer = setTimeout(() => {
      loco.infoTimer = null;
      if (loco.report !== null || loco.infoAttempts >= LOCO_INFO_ATTEMPTS) {
        return;
      }
      loco.infoAttempts++;
      this.connection.requestLocoInfo([address]);
      this.scheduleInfoRetry(address, loco);
    }, LOCO_INFO_RETRY_MS);
  }

  private clearFunctionConfirms(loco: WatchedLoco): void {
    loco.functionConfirms.clear();
    if (loco.functionTimer !== null) {
      clearTimeout(loco.functionTimer);
      loco.functionTimer = null;
    }
  }

  // The track is restored: speeds set during the stop are sent again, so the
  // locos run at what the throttles show.
  private resumeHeld(): void {
    for (const [address, loco] of this.locos) {
      const held = loco.held;
      if (held === null) {
        continue;
      }
      loco.held = null;
      const now = this.now();
      this.shared.noteDrive(address, held.speed, held.forward, now);
      loco.intent = applyChange(
        loco.intent,
        {kind: 'direction', forward: held.forward},
        now,
      );
      this.change(address, loco, {kind: 'speed', speed: held.speed});
      this.connection.resendDrive({
        address,
        steps: loco.steps,
        speed: held.speed,
        forward: held.forward,
      });
      loco.confirm = {speed: held.speed, forward: held.forward, resends: 0};
      this.scheduleConfirm(address, loco);
    }
  }

  private dropHeld(): void {
    for (const [address, loco] of this.locos) {
      if (loco.held !== null) {
        loco.held = null;
        this.publish(address);
      }
    }
  }

  private clearConfirm(loco: WatchedLoco): void {
    loco.confirm = null;
    if (loco.confirmTimer !== null) {
      clearTimeout(loco.confirmTimer);
      loco.confirmTimer = null;
    }
  }

  private clearAllConfirms(): void {
    for (const loco of this.locos.values()) {
      this.clearConfirm(loco);
    }
  }

  private change(address: number, loco: WatchedLoco, change: LocoChange) {
    loco.intent = applyChange(loco.intent, change, this.now());
    // After the hold time the central unit's last report is shown again,
    // whether or not a new report has arrived: a change the central unit
    // ignored must not stay on screen.
    if (loco.intentTimer !== null) {
      clearTimeout(loco.intentTimer);
    }
    loco.intentTimer = setTimeout(() => {
      loco.intentTimer = null;
      loco.intent =
        loco.report === null
          ? emptyIntent()
          : reconcileIntent(loco.intent, loco.report, this.now());
      this.publish(address);
    }, LOCAL_CHANGE_HOLD_MS);
    this.publish(address);
  }

  private handleReport(report: LocoInfo): void {
    const loco = this.locos.get(report.address);
    if (loco === undefined) {
      return;
    }
    const now = this.now();
    loco.report = report;
    if (loco.infoTimer !== null) {
      clearTimeout(loco.infoTimer);
      loco.infoTimer = null;
    }
    loco.intent = reconcileIntent(loco.intent, report, now);
    const {foreignDrive} = this.shared.noteReport(report, now);
    const confirm = loco.confirm;
    if (
      confirm !== null &&
      !report.emergencyStop &&
      report.speed === confirm.speed &&
      report.forward === confirm.forward
    ) {
      this.clearConfirm(loco);
    }
    for (const [index, pending] of loco.functionConfirms) {
      if ((report.functions[index] ?? false) === pending.on) {
        loco.functionConfirms.delete(index);
      }
    }
    if (loco.functionConfirms.size === 0 && loco.functionTimer !== null) {
      clearTimeout(loco.functionTimer);
      loco.functionTimer = null;
    }
    if (foreignDrive) {
      // Another controller drove the loco during a stop: theirs wins.
      loco.held = null;
    }
    if (foreignDrive || report.emergencyStop) {
      // Someone else drove or stopped the loco: their speed and direction
      // are shown at once, and this device's unconfirmed values are dropped,
      // so neither the display nor a resend overrides them.
      this.clearConfirm(loco);
      loco.intent = {
        ...loco.intent,
        speed: undefined,
        emergencyStop: undefined,
        forward: undefined,
      };
    }
    if (foreignDrive) {
      loco.foreignDriveAt = now;
      this.countDrive(loco, FOREIGN_SOURCE);
    }
    this.scheduleSharedExpiry(report.address, loco, now);
    this.publish(report.address);
  }

  // The shared-control flag switches off by time, not by a report, so
  // re-publish when it expires.
  private scheduleSharedExpiry(
    address: number,
    loco: WatchedLoco,
    now: number,
  ) {
    if (loco.sharedTimer !== null) {
      clearTimeout(loco.sharedTimer);
      loco.sharedTimer = null;
    }
    const until = this.shared.sharedUntil(address);
    if (until !== undefined && until > now) {
      loco.sharedTimer = setTimeout(() => {
        loco.sharedTimer = null;
        this.publish(address);
      }, until - now);
    }
  }

  private publish(address: number): void {
    const loco = this.locos.get(address);
    if (loco === undefined) {
      return;
    }
    const shown = this.shown(loco);
    // Remembered values are shown but not confirmed.
    shown.known = loco.report !== null;
    for (const [index, pending] of loco.functionConfirms) {
      shown.functions[index] = pending.on;
    }
    if (loco.held !== null) {
      shown.speed = loco.held.speed;
      shown.forward = loco.held.forward;
      shown.emergencyStop = false;
    }
    const live: LiveLoco = {
      ...shown,
      shared: this.shared.isShared(address, this.now()),
      foreignDriveAt: loco.foreignDriveAt,
      drivenBy: loco.drivenBy,
    };
    // Until the central unit reports the mode, show the configured one.
    live.speedSteps ??= loco.steps;
    useLocoStore.setState((state) => ({
      locos: {...state.locos, [address]: live},
    }));
  }

  private release(address: number): void {
    const loco = this.locos.get(address);
    if (loco === undefined) {
      return;
    }
    if (loco.sharedTimer !== null) {
      clearTimeout(loco.sharedTimer);
    }
    if (loco.intentTimer !== null) {
      clearTimeout(loco.intentTimer);
    }
    this.clearConfirm(loco);
    this.clearFunctionConfirms(loco);
    if (loco.infoTimer !== null) {
      clearTimeout(loco.infoTimer);
    }
    const last = this.base(loco);
    if (last !== null) {
      this.remembered.set(address, last);
    }
    loco.unwatch();
    this.locos.delete(address);
    this.shared.forget(address);
    useLocoStore.setState((state) => {
      const locos = {...state.locos};
      delete locos[address];
      return {locos};
    });
  }
}
