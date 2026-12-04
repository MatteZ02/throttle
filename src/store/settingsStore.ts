import type {SQLiteStorage} from 'expo-sqlite/kv-store';
import {create} from 'zustand';
import {createJSONStorage, persist, StateStorage} from 'zustand/middleware';
import {DEFAULT_STOP_MODE, StopMode} from '../driving/globalStop';
import {RecentEntry, withoutRecent, withRecent} from '../library/recent';
import {VehicleRef} from '../library/types';
import {SpeedSteps, Z21_DEFAULT_PORT} from '../protocol';
import {LanguageSetting} from '../strings';
import {
  AddressChoice,
  DEFAULT_ADDRESS,
  DEFAULT_THROTTLE_ADDRESSES,
  DEFAULT_THROTTLES,
  migrateSettings,
  ThrottleIndex,
  selectionFor,
  ThrottleSelection,
  withoutVehicle,
  withSelection,
} from './throttleSelection';

// Brief §6.1.
export const DEFAULT_HOST = '192.168.0.111';

// The persisted settings' version; migrateSettings brings older ones up to
// it. Backups store it with the settings.
export const SETTINGS_VERSION = 3;

export type Settings = {
  host: string;
  port: number;
  stopMode: StopMode;
  // What each throttle drives (index: ThrottleIndex).
  throttles: ThrottleSelection[];
  // Locos, consists and plain addresses driven recently, latest first
  // (quick-switch strip).
  recent: RecentEntry[];
  // The plain address each throttle last drove (index: ThrottleIndex).
  throttleAddresses: AddressChoice[];
  // What the strip below the throttle shows.
  vehicleBar: VehicleBarMode;
  // What the throttle slider does.
  driveMode: DriveMode;
  // 'system' follows the phone; unsupported languages fall back to English.
  language: LanguageSetting;
};

// 'recent': recently driven, latest first. 'all': the whole vehicle list in
// its own order (Vehicles → Arrange), top of the list leftmost. The default
// is 'all', as in Roco's Z21 app.
export type VehicleBarMode = 'recent' | 'all';
export const VEHICLE_BAR_MODES: VehicleBarMode[] = ['recent', 'all'];

// 'speed': the slider sets the speed (the default). 'powerHandle': the slider
// is a power/brake handle; see src/driving/powerHandle.ts.
export type DriveMode = 'speed' | 'powerHandle';
export const DRIVE_MODES: DriveMode[] = ['speed', 'powerHandle'];

type SettingsStore = Settings & {
  update: (changes: Partial<Settings>) => void;
};

type KeyValueStorage = Pick<
  SQLiteStorage,
  'getItemSync' | 'setItemSync' | 'removeItemSync'
>;

let backing: KeyValueStorage | null | undefined;

// Loaded on first use, not imported at the top: if the native SQLite module
// fails, the app must still start (the STOP button lives in it), only without
// remembering settings.
const getBacking = (): KeyValueStorage | null => {
  if (backing === undefined) {
    try {
      const kvStore = require('expo-sqlite/kv-store') as {
        default: KeyValueStorage;
      };
      backing = kvStore.default;
    } catch (error) {
      console.warn(
        'Settings storage unavailable; settings are not saved',
        error,
      );
      backing = null;
    }
  }
  return backing;
};

// Synchronous storage: settings are loaded before the first render, so the
// app can connect at start-up without waiting.
const storage: StateStorage = {
  getItem: (name) => getBacking()?.getItemSync(name) ?? null,
  setItem: (name, value) => {
    getBacking()?.setItemSync(name, value);
  },
  removeItem: (name) => {
    getBacking()?.removeItemSync(name);
  },
};

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      host: DEFAULT_HOST,
      port: Z21_DEFAULT_PORT,
      stopMode: DEFAULT_STOP_MODE,
      throttles: DEFAULT_THROTTLES,
      recent: [],
      throttleAddresses: DEFAULT_THROTTLE_ADDRESSES,
      vehicleBar: 'all',
      driveMode: 'speed',
      language: 'system',
      update: (changes) => {
        set(changes);
      },
    }),
    {
      name: 'settings',
      version: SETTINGS_VERSION,
      storage: createJSONStorage(() => storage),
      partialize: ({update: _update, ...settings}) => settings,
      migrate: (persisted, version) =>
        migrateSettings(persisted, version) as unknown as SettingsStore,
    },
  ),
);

// The saved settings without the store's functions, e.g. for a backup.
export const currentSettings = (): Settings => {
  const {update: _update, ...settings} = useSettingsStore.getState();
  return settings;
};

// One constant object, so the selector result stays stable between renders.
const NO_SELECTION: ThrottleSelection = {kind: 'none'};

export const useThrottleSelection = (index: ThrottleIndex): ThrottleSelection =>
  useSettingsStore((state) => state.throttles[index] ?? NO_SELECTION);

// Puts a library loco or consist on a throttle and remembers it as
// recently driven.
export const chooseVehicleToDrive = (
  index: ThrottleIndex,
  ref: VehicleRef,
): void => {
  const settings = useSettingsStore.getState();
  settings.update({
    throttles: withSelection(settings.throttles, index, selectionFor(ref)),
    recent: withRecent(settings.recent, ref),
  });
};

// The plain address a throttle last drove, where "Drive by address" starts.
export const useThrottleAddress = (index: ThrottleIndex): AddressChoice =>
  useSettingsStore(
    (state) => state.throttleAddresses[index] ?? DEFAULT_ADDRESS,
  );

// Puts a plain address (not in the library) on a throttle, remembers it for
// that throttle and as recently driven.
export const chooseAddressToDrive = (
  index: ThrottleIndex,
  address: number,
  speedSteps: SpeedSteps,
): void => {
  const settings = useSettingsStore.getState();
  const throttleAddresses = DEFAULT_THROTTLE_ADDRESSES.map((fallback, i) =>
    i === index
      ? {address, speedSteps}
      : (settings.throttleAddresses[i] ?? fallback),
  );
  settings.update({
    throttles: withSelection(settings.throttles, index, {
      kind: 'address',
      address,
      speedSteps,
    }),
    recent: withRecent(settings.recent, {kind: 'address', address, speedSteps}),
    throttleAddresses,
  });
};

// Forgets a deleted loco or consist everywhere in the settings.
export const forgetVehicle = (ref: VehicleRef): void => {
  const settings = useSettingsStore.getState();
  settings.update({
    throttles: withoutVehicle(settings.throttles, ref),
    recent: withoutRecent(settings.recent, ref),
  });
};
