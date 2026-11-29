import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import {File, Paths} from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {LibraryService} from '../library/LibraryService';
import {filePhotoStore} from '../library/photos';
import {currentSettings, useSettingsStore} from '../store/settingsStore';
import {
  backupFileName,
  createBackup,
  readBackup,
  ReadBackupResult,
} from './backupFormat';
import {settingsBackup} from './backupSettings';
import {SettingsAccess} from './restoreBackup';

// Native side of backups: write the file and offer it through the share
// sheet, and pick a file to restore. The format is in backupFormat.ts.

export const appVersion = (): string => Constants.expoConfig?.version ?? '';

export const settingsAccess: SettingsAccess = {
  get: currentSettings,
  update: (changes) => {
    useSettingsStore.getState().update(changes);
  },
};

export type ExportResult = 'shared' | 'sharingUnavailable';

// Writes the backup into the cache and opens the share sheet ("Save to
// Files", AirDrop, e-mail…). The cached file is replaced by the next backup.
export const exportBackup = async (
  library: LibraryService,
  sharingTitle: string,
): Promise<ExportResult> => {
  if (!(await Sharing.isAvailableAsync())) {
    return 'sharingUnavailable';
  }
  const now = new Date();
  const bytes = await createBackup({
    library: await library.snapshot(),
    settings: settingsBackup(currentSettings()),
    appVersion: appVersion(),
    createdAt: now,
    readPhoto: (name) => filePhotoStore.read(name),
  });
  const file = new File(Paths.cache, backupFileName(now));
  if (file.exists) {
    file.delete();
  }
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
    dialogTitle: sharingTitle,
  });
  return 'shared';
};

export type PickBackupResult =
  | {status: 'cancelled'}
  | {status: 'read'; fileName: string; result: ReadBackupResult};

export const pickBackup = async (): Promise<PickBackupResult> => {
  const picked = await DocumentPicker.getDocumentAsync({
    // Neither system knows the .throttle type; any file, checked after
    // reading.
    type: '*/*',
    copyToCacheDirectory: true,
  });
  if (picked.canceled || picked.assets.length === 0) {
    return {status: 'cancelled'};
  }
  const asset = picked.assets[0];
  const file = new File(asset.uri);
  try {
    return {
      status: 'read',
      fileName: asset.name,
      result: readBackup(await file.bytes()),
    };
  } finally {
    if (file.exists) {
      file.delete();
    }
  }
};
