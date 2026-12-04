import {strToU8, unzipSync, zipSync} from 'fflate';
import {SqlDatabase} from '../../db/database';
import {LibrarySnapshot} from '../../db/librarySnapshot';
import {migrate} from '../../db/migrations';
import {openTestDatabase} from '../../db/testUtils/nodeSqlite';
import {defaultFunctions} from '../../library/functionSlots';
import {
  libraryDatabase,
  LibraryService,
  PhotoStore,
} from '../../library/LibraryService';
import {emptyDetails, LocoDraft} from '../../library/types';
import {useLibraryStore} from '../../store/libraryStore';
import {Settings, SETTINGS_VERSION} from '../../store/settingsStore';
import {
  BACKUP_FORMAT_VERSION,
  backupFileName,
  createBackup,
  readBackup,
  ReadBackupResult,
} from '../backupFormat';
import {
  keepMatchingVehicles,
  restoredSettings,
  settingsBackup,
} from '../backupSettings';
import {
  deleteAllVehicles,
  restoreBackup,
  SettingsAccess,
} from '../restoreBackup';

// Photo files in memory.
const memoryPhotos = () => {
  const files = new Map<string, Uint8Array>();
  let counter = 0;
  const store: PhotoStore = {
    copy: (name) => {
      const copy = `copy-${++counter}.jpg`;
      files.set(copy, files.get(name) ?? new Uint8Array());
      return copy;
    },
    remove: (name) => {
      files.delete(name);
    },
    read: async (name) => files.get(name) ?? null,
    write: async (content) => {
      const name = `photo-${++counter}.jpg`;
      files.set(name, content);
      return name;
    },
  };
  return {files, store};
};

const setup = async (wrap: (db: SqlDatabase) => SqlDatabase = (db) => db) => {
  const db = openTestDatabase();
  await migrate(db);
  const photos = memoryPhotos();
  const service = new LibraryService(
    Promise.resolve(libraryDatabase(wrap(db))),
    photos.store,
  );
  await service.load();
  return {db, service, photos};
};

const draft = (overrides: Partial<LocoDraft> = {}): LocoDraft => ({
  name: 'Vectron',
  address: 6503,
  speedSteps: 128,
  maxSpeed: 200,
  speedDisplay: 'kmh',
  acceleration: 5,
  braking: 5,
  speedTimes: [],
  photo: null,
  notes: '',
  details: emptyDetails(),
  functions: defaultFunctions(2),
  ...overrides,
});

const saved = (result: {ok: boolean; id?: number}): number => {
  if (!result.ok || result.id === undefined) {
    throw new Error('save failed');
  }
  return result.id;
};

// A library with every kind of field filled in.
const fillLibrary = async (
  service: LibraryService,
  files: Map<string, Uint8Array>,
) => {
  files.set('vectron.jpg', new Uint8Array([1, 2, 3, 4]));
  files.set('train.jpg', new Uint8Array([9, 8, 7]));
  const vectron = saved(
    await service.save(
      draft({
        photo: 'vectron.jpg',
        notes: 'Runs best forwards.\nCheck the pantograph.',
        acceleration: 2.5,
        braking: 7,
        speedTimes: [
          {step: 40, seconds: 12.5},
          {step: 80, seconds: 6.25},
        ],
        details: {
          fullName: 'Siemens Vectron Sr3',
          railway: 'VR',
          articleNumber: '73999',
          decoderType: 'Zimo MS450',
          buildYear: '2017',
        },
        functions: [
          {number: 0, name: 'Light', icon: 'light', momentary: false, slot: 0},
          {number: 2, name: 'Horn', icon: 'horn', momentary: true, slot: 7},
          {number: 28, name: '', icon: 'none', momentary: false, slot: 30},
        ],
      }),
    ),
  );
  const dv12 = saved(
    await service.save(
      draft({
        name: 'Dv12',
        address: 2501,
        speedSteps: 28,
        maxSpeed: 125,
        speedDisplay: 'step',
        functions: [],
      }),
    ),
  );
  const sm = saved(
    await service.save(
      draft({name: 'Sm3', address: 3, speedSteps: 14, speedDisplay: 'mph'}),
    ),
  );
  saved(
    await service.saveConsist({
      name: 'Double Dv12',
      photo: 'train.jpg',
      members: [
        {locoId: dv12, reversed: false, speedOffset: 0},
        {locoId: vectron, reversed: true, speedOffset: -3},
      ],
    }),
  );
  // A list order other than the insertion order.
  await service.move({kind: 'loco', id: sm}, -1);
  return {vectron, dv12, sm};
};

// The snapshot with photo names replaced by their contents, since a restore
// stores photos under new names.
const comparable = (
  snapshot: LibrarySnapshot,
  files: Map<string, Uint8Array>,
) => {
  const photo = (name: string | null) =>
    name === null ? null : Array.from(files.get(name) ?? []);
  return {
    locos: snapshot.locos.map((loco) => ({...loco, photo: photo(loco.photo)})),
    consists: snapshot.consists.map((consist) => ({
      ...consist,
      photo: photo(consist.photo),
    })),
    order: snapshot.order,
  };
};

const settings = (overrides: Partial<Settings> = {}): Settings => ({
  host: '192.168.0.111',
  port: 21105,
  stopMode: 'powerOff',
  throttles: [{kind: 'address', address: 3, speedSteps: 128}, {kind: 'none'}],
  recent: [],
  throttleAddresses: [
    {address: 3, speedSteps: 128},
    {address: 3, speedSteps: 128},
  ],
  vehicleBar: 'all',
  driveMode: 'speed',
  language: 'system',
  ...overrides,
});

const settingsAccess = (initial: Settings) => {
  let current = initial;
  const access: SettingsAccess = {
    get: () => current,
    update: (changes) => {
      current = {...current, ...changes};
    },
  };
  return {access, get: () => current};
};

const makeBackup = async (
  service: LibraryService,
  photos: ReturnType<typeof memoryPhotos>,
  savedSettings: Settings = settings(),
) =>
  await createBackup({
    library: await service.snapshot(),
    settings: settingsBackup(savedSettings),
    appVersion: '0.2.7',
    createdAt: new Date('2026-11-29T10:15:00Z'),
    readPhoto: photos.store.read,
  });

const expectBackup = (result: ReadBackupResult) => {
  if (!result.ok) {
    throw new Error(`not read: ${result.reason}`);
  }
  return result.backup;
};

// Rewrites one JSON file inside a backup.
const editBackup = (
  bytes: Uint8Array,
  path: string,
  edit: (json: Record<string, unknown>) => unknown,
): Uint8Array => {
  const files = unzipSync(bytes);
  const json = JSON.parse(new TextDecoder().decode(files[path]));
  files[path] = strToU8(JSON.stringify(edit(json)));
  return zipSync(files);
};

beforeEach(() => {
  useLibraryStore.setState({
    loaded: false,
    error: null,
    locos: [],
    consists: [],
    order: [],
  });
});

describe('backup file', () => {
  it('is named after the local date', () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe(
      'throttle-backup-2026-01-05.throttle',
    );
  });

  it('contains a manifest, the library, settings and the photos', async () => {
    const {service, photos} = await setup();
    await fillLibrary(service, photos.files);
    const files = unzipSync(await makeBackup(service, photos));
    expect(Object.keys(files).sort()).toEqual([
      'library.json',
      'manifest.json',
      'photos/train.jpg',
      'photos/vectron.jpg',
      'settings.json',
    ]);
    const manifest = JSON.parse(
      new TextDecoder().decode(files['manifest.json']),
    );
    expect(manifest).toEqual({
      format: 'throttle-backup',
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion: '0.2.7',
      createdAt: '2026-11-29T10:15:00.000Z',
      locos: 3,
      consists: 1,
      photos: 2,
    });
    expect(Array.from(files['photos/vectron.jpg'])).toEqual([1, 2, 3, 4]);
  });

  it('reads back what it wrote, with the date and app version', async () => {
    const {service, photos} = await setup();
    await fillLibrary(service, photos.files);
    const backup = expectBackup(readBackup(await makeBackup(service, photos)));
    expect(backup.manifest).toMatchObject({
      appVersion: '0.2.7',
      createdAt: '2026-11-29T10:15:00.000Z',
      locos: 3,
      consists: 1,
      photos: 2,
    });
    expect(backup.library).toEqual(await service.snapshot());
    expect(backup.settings).toEqual({
      version: SETTINGS_VERSION,
      state: settings(),
    });
  });

  it('leaves out a photo whose file is missing', async () => {
    const {service, photos} = await setup();
    await fillLibrary(service, photos.files);
    photos.files.delete('train.jpg');
    const backup = expectBackup(readBackup(await makeBackup(service, photos)));
    expect(backup.library.consists[0].photo).toBeNull();
    expect(backup.manifest.photos).toBe(1);
  });

  it('refuses a backup from a newer format version', async () => {
    const {service, photos} = await setup();
    const bytes = editBackup(
      await makeBackup(service, photos),
      'manifest.json',
      (manifest) => ({...manifest, formatVersion: BACKUP_FORMAT_VERSION + 1}),
    );
    expect(readBackup(bytes)).toEqual({
      ok: false,
      reason: 'newer',
      formatVersion: BACKUP_FORMAT_VERSION + 1,
    });
  });

  it('reads older format versions', async () => {
    // Version 1 is the oldest; a file stating it must stay readable.
    const {service, photos} = await setup();
    await fillLibrary(service, photos.files);
    const bytes = editBackup(
      await makeBackup(service, photos),
      'manifest.json',
      (manifest) => ({...manifest, formatVersion: 1}),
    );
    expect(readBackup(bytes).ok).toBe(true);
  });

  it('tells apart other files and damaged backups', async () => {
    expect(readBackup(strToU8('not a zip'))).toEqual({
      ok: false,
      reason: 'notBackup',
    });
    expect(readBackup(zipSync({'Loco.sqlite': strToU8('x')}))).toEqual({
      ok: false,
      reason: 'notBackup',
    });
    const {service, photos} = await setup();
    await fillLibrary(service, photos.files);
    const good = await makeBackup(service, photos);
    const badAddress = editBackup(good, 'library.json', (library) => ({
      ...library,
      locos: (library.locos as Record<string, unknown>[]).map((loco) => ({
        ...loco,
        address: 99999,
      })),
    }));
    expect(readBackup(badAddress)).toEqual({ok: false, reason: 'invalid'});
    const missingMember = editBackup(good, 'library.json', (library) => ({
      ...library,
      locos: (library.locos as {id: number}[]).filter((loco) => loco.id !== 1),
    }));
    expect(readBackup(missingMember)).toEqual({ok: false, reason: 'invalid'});
  });
});

describe('restore', () => {
  it('export → restore gives an identical library', async () => {
    const source = await setup();
    await fillLibrary(source.service, source.photos.files);
    const original = await source.service.snapshot();
    const bytes = await makeBackup(source.service, source.photos);

    // Into a phone that already has other vehicles.
    const target = await setup();
    target.photos.files.set('old.jpg', new Uint8Array([5]));
    saved(
      await target.service.save(
        draft({name: 'Other', address: 44, photo: 'old.jpg'}),
      ),
    );
    const access = settingsAccess(settings());
    await restoreBackup(
      target.service,
      expectBackup(readBackup(bytes)),
      false,
      access.access,
    );

    const restored = await target.service.snapshot();
    expect(comparable(restored, target.photos.files)).toEqual(
      comparable(original, source.photos.files),
    );
    expect(useLibraryStore.getState()).toMatchObject({
      locos: restored.locos,
      consists: restored.consists,
      order: restored.order,
    });
    // The replaced loco's photo is gone; only the restored ones are left.
    expect([...target.photos.files.keys()].sort()).toEqual(
      [restored.locos[0].photo, restored.consists[0].photo].sort(),
    );
  });

  it('restores into the same phone and keeps throttle selections', async () => {
    const {service, photos} = await setup();
    const {vectron} = await fillLibrary(service, photos.files);
    const before = comparable(await service.snapshot(), photos.files);
    const bytes = await makeBackup(service, photos);
    const access = settingsAccess(
      settings({
        throttles: [{kind: 'library', locoId: vectron}, {kind: 'none'}],
        recent: [{kind: 'loco', id: vectron}],
      }),
    );
    await restoreBackup(
      service,
      expectBackup(readBackup(bytes)),
      false,
      access.access,
    );
    expect(comparable(await service.snapshot(), photos.files)).toEqual(before);
    expect(access.get().throttles[0]).toEqual({
      kind: 'library',
      locoId: vectron,
    });
    expect(access.get().recent).toEqual([{kind: 'loco', id: vectron}]);
  });

  it('leaves the original intact when the restore fails', async () => {
    let failInserts = false;
    const {service, photos} = await setup((db) => ({
      ...db,
      runAsync: (source, ...params) =>
        failInserts && source.includes('INSERT INTO consist_members')
          ? Promise.reject(new Error('disk full'))
          : db.runAsync(source, ...params),
    }));
    const {vectron} = await fillLibrary(service, photos.files);
    const original = await service.snapshot();
    const originalFiles = new Map(photos.files);

    const other = await setup();
    await fillLibrary(other.service, other.photos.files);
    saved(await other.service.save(draft({name: 'Extra', address: 77})));
    const backup = expectBackup(
      readBackup(await makeBackup(other.service, other.photos)),
    );

    const initialSettings = settings({
      host: '10.0.0.5',
      throttles: [{kind: 'library', locoId: vectron}, {kind: 'none'}],
    });
    const access = settingsAccess(initialSettings);
    failInserts = true;
    await expect(
      restoreBackup(service, backup, true, access.access),
    ).rejects.toThrow('disk full');

    expect(await service.snapshot()).toEqual(original);
    // Photos written for the restore were removed; the old ones are kept.
    expect(photos.files).toEqual(originalFiles);
    expect(access.get()).toEqual(initialSettings);
  });

  it('restores settings only when asked for', async () => {
    const {service, photos} = await setup();
    const {dv12} = await fillLibrary(service, photos.files);
    const backedUp = settings({
      host: '192.168.1.20',
      stopMode: 'emergencyStopOnly',
      driveMode: 'powerHandle',
      language: 'fi',
      throttles: [{kind: 'library', locoId: dv12}, {kind: 'none'}],
      recent: [
        {kind: 'loco', id: dv12},
        {kind: 'address', address: 44, speedSteps: 28},
        {kind: 'loco', id: 999},
      ],
      throttleAddresses: [
        {address: 44, speedSteps: 28},
        {address: 5, speedSteps: 128},
      ],
    });
    const bytes = await makeBackup(service, photos, backedUp);

    const kept = settingsAccess(settings());
    await restoreBackup(
      service,
      expectBackup(readBackup(bytes)),
      false,
      kept.access,
    );
    expect(kept.get()).toEqual(settings());

    const restored = settingsAccess(settings());
    const result = await restoreBackup(
      service,
      expectBackup(readBackup(bytes)),
      true,
      restored.access,
    );
    expect(result.settingsRestored).toBe(true);
    // A vehicle the library does not have is dropped; plain addresses stay.
    expect(restored.get()).toEqual({
      ...backedUp,
      recent: [
        {kind: 'loco', id: dv12},
        {kind: 'address', address: 44, speedSteps: 28},
      ],
    });
  });

  it('clears throttles that would now drive a different loco', () => {
    const before: LibrarySnapshot = {
      locos: [{...draft(), id: 1}],
      consists: [],
      order: [{kind: 'loco', id: 1}],
    };
    const after: LibrarySnapshot = {
      locos: [{...draft({name: 'Dv12', address: 2501}), id: 1}],
      consists: [],
      order: [{kind: 'loco', id: 1}],
    };
    expect(
      keepMatchingVehicles(
        {
          throttles: [
            {kind: 'library', locoId: 1},
            {kind: 'address', address: 3, speedSteps: 128},
          ],
          recent: [
            {kind: 'loco', id: 1},
            {kind: 'address', address: 3, speedSteps: 128},
          ],
        },
        before,
        after,
      ),
    ).toEqual({
      throttles: [
        {kind: 'none'},
        {kind: 'address', address: 3, speedSteps: 128},
      ],
      recent: [{kind: 'address', address: 3, speedSteps: 128}],
    });
  });
});

describe('restored settings', () => {
  it('migrates settings saved by an older version', () => {
    expect(
      restoredSettings(
        {
          version: 1,
          state: {host: '10.0.0.9', driveLocoId: 4, recentLocoIds: [4]},
        },
        settings(),
      ),
    ).toEqual(
      settings({
        host: '10.0.0.9',
        throttles: [{kind: 'library', locoId: 4}, {kind: 'none'}],
        recent: [{kind: 'loco', id: 4}],
      }),
    );
  });

  it('keeps the current value of anything malformed', () => {
    const current = settings({host: '10.1.1.1', language: 'en'});
    expect(
      restoredSettings(
        {
          version: SETTINGS_VERSION,
          state: {
            host: '',
            port: 70000,
            stopMode: 'explode',
            throttles: [{kind: 'library'}],
            recent: 'none',
            vehicleBar: 7,
            language: 'xx',
          },
        },
        current,
      ),
    ).toEqual(current);
  });
});

describe('delete all vehicles', () => {
  it('deletes locos, consists and photos, and clears the throttles', async () => {
    const {service, photos} = await setup();
    const {sm} = await fillLibrary(service, photos.files);
    const access = settingsAccess(
      settings({
        throttles: [
          {kind: 'library', locoId: sm},
          {kind: 'address', address: 5, speedSteps: 28},
        ],
        recent: [{kind: 'loco', id: sm}],
      }),
    );
    await deleteAllVehicles(service, access.access);
    expect(await service.snapshot()).toEqual({
      locos: [],
      consists: [],
      order: [],
    });
    expect(photos.files.size).toBe(0);
    expect(access.get().throttles).toEqual([
      {kind: 'none'},
      {kind: 'address', address: 5, speedSteps: 28},
    ]);
    expect(access.get().recent).toEqual([]);
  });
});
