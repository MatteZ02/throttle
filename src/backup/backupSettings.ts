import {StopMode} from '../driving/globalStop';
import {LibrarySnapshot} from '../db/librarySnapshot';
import {sameVehicle, VehicleRef} from '../library/types';
import {
  DRIVE_MODES,
  Settings,
  SETTINGS_VERSION,
  VEHICLE_BAR_MODES,
} from '../store/settingsStore';
import {
  migrateSettings,
  selectionRef,
  THROTTLE_COUNT,
  ThrottleSelection,
} from '../store/throttleSelection';
import {LANGUAGES} from '../strings';
import {SettingsBackup} from './backupFormat';

// Settings in and out of backups. Pure logic.

const STOP_MODES: StopMode[] = [
  'emergencyStopThenPowerOff',
  'emergencyStopOnly',
  'powerOff',
];

export const settingsBackup = (settings: Settings): SettingsBackup => ({
  version: SETTINGS_VERSION,
  state: {...settings},
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const toRef = (value: unknown): VehicleRef | null =>
  isRecord(value) &&
  (value.kind === 'loco' || value.kind === 'consist') &&
  isId(value.id)
    ? {kind: value.kind, id: value.id}
    : null;

const toSelection = (value: unknown): ThrottleSelection | null => {
  if (!isRecord(value)) {
    return null;
  }
  switch (value.kind) {
    case 'library':
      return isId(value.locoId)
        ? {kind: 'library', locoId: value.locoId}
        : null;
    case 'consist':
      return isId(value.consistId)
        ? {kind: 'consist', consistId: value.consistId}
        : null;
    case 'address':
      return isId(value.address) &&
        (value.speedSteps === 14 ||
          value.speedSteps === 28 ||
          value.speedSteps === 128)
        ? {
            kind: 'address',
            address: value.address,
            speedSteps: value.speedSteps,
          }
        : null;
    case 'none':
      return {kind: 'none'};
    default:
      return null;
  }
};

const oneOf = <T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
): T => (options.includes(value as T) ? (value as T) : fallback);

// The settings from a backup, brought up to the current version. Anything
// missing or malformed keeps its current value, so a damaged settings file
// can never leave the app unusable.
export const restoredSettings = (
  backup: SettingsBackup,
  current: Settings,
): Settings => {
  const state =
    backup.version < SETTINGS_VERSION
      ? migrateSettings(backup.state, backup.version)
      : backup.state;
  const port = state.port;
  const throttles = Array.isArray(state.throttles)
    ? state.throttles.map(toSelection)
    : [];
  const recent = Array.isArray(state.recent) ? state.recent.map(toRef) : null;
  return {
    host:
      typeof state.host === 'string' && state.host.trim() !== ''
        ? state.host.trim()
        : current.host,
    port:
      typeof port === 'number' &&
      Number.isInteger(port) &&
      port >= 1 &&
      port <= 65535
        ? port
        : current.port,
    stopMode: oneOf(state.stopMode, STOP_MODES, current.stopMode),
    throttles:
      throttles.length === THROTTLE_COUNT &&
      throttles.every((selection) => selection !== null)
        ? throttles
        : current.throttles,
    recent: recent?.every((ref) => ref !== null) ? recent : current.recent,
    vehicleBar: oneOf(state.vehicleBar, VEHICLE_BAR_MODES, current.vehicleBar),
    driveMode: oneOf(state.driveMode, DRIVE_MODES, current.driveMode),
    language: oneOf(
      state.language,
      ['system', ...(Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[])],
      current.language,
    ),
  };
};

const sameEntry = (
  ref: VehicleRef,
  before: LibrarySnapshot,
  after: LibrarySnapshot,
): boolean => {
  if (ref.kind === 'loco') {
    const old = before.locos.find((loco) => loco.id === ref.id);
    const next = after.locos.find((loco) => loco.id === ref.id);
    return (
      next !== undefined &&
      old?.name === next.name &&
      old.address === next.address
    );
  }
  const old = before.consists.find((consist) => consist.id === ref.id);
  const next = after.consists.find((consist) => consist.id === ref.id);
  return next !== undefined && old?.name === next.name;
};

// After the library was replaced (settings kept): the throttles and the
// recent list keep only vehicles that are still the same entry (same id
// and name, and for a loco the same address). Anything else is cleared, so
// a throttle never silently drives a different loco.
export const keepMatchingVehicles = (
  settings: Pick<Settings, 'throttles' | 'recent'>,
  before: LibrarySnapshot,
  after: LibrarySnapshot,
): Pick<Settings, 'throttles' | 'recent'> => ({
  throttles: settings.throttles.map((selection) => {
    const ref = selectionRef(selection);
    return ref === null || sameEntry(ref, before, after)
      ? selection
      : {kind: 'none'};
  }),
  recent: settings.recent.filter((ref) => sameEntry(ref, before, after)),
});

// After restoring settings with the library: drops references to vehicles
// the restored library does not have.
export const keepExistingVehicles = (
  settings: Pick<Settings, 'throttles' | 'recent'>,
  library: LibrarySnapshot,
): Pick<Settings, 'throttles' | 'recent'> => {
  const exists = (ref: VehicleRef) =>
    ref.kind === 'loco'
      ? library.locos.some((loco) => loco.id === ref.id)
      : library.consists.some((consist) => consist.id === ref.id);
  return {
    throttles: settings.throttles.map((selection) => {
      const ref = selectionRef(selection);
      return ref === null || exists(ref) ? selection : {kind: 'none'};
    }),
    recent: settings.recent.filter(
      (ref, index, all) =>
        exists(ref) &&
        all.findIndex((other) => sameVehicle(other, ref)) === index,
    ),
  };
};
