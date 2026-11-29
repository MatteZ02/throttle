import type {LibraryService} from '../library/LibraryService';
import type {Settings} from '../store/settingsStore';
import {BackupContents} from './backupFormat';
import {
  keepExistingVehicles,
  keepMatchingVehicles,
  restoredSettings,
} from './backupSettings';

// Access to the settings store, so tests can use a plain object.
export type SettingsAccess = {
  get: () => Settings;
  update: (changes: Partial<Settings>) => void;
};

export type RestoreResult = {settingsRestored: boolean};

// Replaces the library with the backup's (all or nothing; see
// LibraryService.replaceAll), then the settings if asked for. Throttles and
// the recent list never keep a vehicle that is gone or now another entry.
export const restoreBackup = async (
  library: LibraryService,
  backup: BackupContents,
  alsoSettings: boolean,
  settings: SettingsAccess,
): Promise<RestoreResult> => {
  const before = await library.snapshot();
  await library.replaceAll(backup.library, backup.photos);
  const current = settings.get();
  if (alsoSettings && backup.settings !== null) {
    const next = restoredSettings(backup.settings, current);
    settings.update({...next, ...keepExistingVehicles(next, backup.library)});
    return {settingsRestored: true};
  }
  settings.update(keepMatchingVehicles(current, before, backup.library));
  return {settingsRestored: false};
};

// Deletes every loco and consist, and clears them from the throttles and
// the recent list.
export const deleteAllVehicles = async (
  library: LibraryService,
  settings: SettingsAccess,
): Promise<void> => {
  await library.deleteAll();
  settings.update(
    keepExistingVehicles(settings.get(), {locos: [], consists: [], order: []}),
  );
};
