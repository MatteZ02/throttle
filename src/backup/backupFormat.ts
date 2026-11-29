import {strFromU8, strToU8, unzipSync, zipSync, Zippable} from 'fflate';
import {LibrarySnapshot} from '../db/librarySnapshot';
import {
  Consist,
  ConsistMember,
  Loco,
  LocoFunction,
  SpeedTime,
  VehicleRef,
} from '../library/types';
import {validateConsistDraft, validateDraft} from '../library/validation';

// A Throttle backup (.throttle) is a zip with:
// - manifest.json: format, format version, app version, creation time and
//   counts;
// - library.json: every loco and consist with their ids and the list order;
// - photos/<name>: the photo files named in library.json;
// - settings.json: the saved settings, restored only on request.
//
// The format is versioned. Older versions are read (upgradeLibrary brings
// them up to date); newer ones are refused, as their meaning is unknown.
// Pure logic: no React Native imports.

export const BACKUP_FORMAT = 'throttle-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_EXTENSION = 'throttle';

const MANIFEST = 'manifest.json';
const LIBRARY = 'library.json';
const SETTINGS = 'settings.json';
const PHOTO_DIRECTORY = 'photos/';

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  appVersion: string;
  // ISO 8601.
  createdAt: string;
  locos: number;
  consists: number;
  photos: number;
};

// Settings as zustand's persist middleware stores them: the state and its
// version (see settingsStore.ts).
export type SettingsBackup = {version: number; state: Record<string, unknown>};

export type BackupContents = {
  manifest: BackupManifest;
  library: LibrarySnapshot;
  // Photo name (as in library.json) -> file contents.
  photos: Map<string, Uint8Array>;
  // Null if the backup has no readable settings.
  settings: SettingsBackup | null;
};

export type ReadBackupResult =
  | {ok: true; backup: BackupContents}
  | {ok: false; reason: 'notBackup' | 'invalid'}
  | {ok: false; reason: 'newer'; formatVersion: number};

// "throttle-backup-2026-11-29.throttle", in local time.
export const backupFileName = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}`;
  return `throttle-backup-${day}.${BACKUP_EXTENSION}`;
};

const photoNames = (library: LibrarySnapshot): string[] => [
  ...new Set(
    [...library.locos, ...library.consists]
      .map((vehicle) => vehicle.photo)
      .filter((photo): photo is string => photo !== null),
  ),
];

export type BackupInput = {
  library: LibrarySnapshot;
  settings: SettingsBackup;
  appVersion: string;
  createdAt: Date;
  // Reads a stored photo; null if the file is missing (the backup then has
  // no photo for that vehicle).
  readPhoto: (name: string) => Promise<Uint8Array | null>;
};

// Builds the backup file's bytes.
export const createBackup = async (input: BackupInput): Promise<Uint8Array> => {
  const photos = new Map<string, Uint8Array>();
  for (const name of photoNames(input.library)) {
    const content = await input.readPhoto(name);
    if (content !== null) {
      photos.set(name, content);
    }
  }
  const withPhoto = <T extends {photo: string | null}>(vehicle: T): T => ({
    ...vehicle,
    photo:
      vehicle.photo !== null && photos.has(vehicle.photo)
        ? vehicle.photo
        : null,
  });
  const library: LibrarySnapshot = {
    locos: input.library.locos.map(withPhoto),
    consists: input.library.consists.map(withPhoto),
    order: input.library.order,
  };
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: input.appVersion,
    createdAt: input.createdAt.toISOString(),
    locos: library.locos.length,
    consists: library.consists.length,
    photos: photos.size,
  };
  const json = (value: unknown) => strToU8(JSON.stringify(value, null, 2));
  const files: Zippable = {
    [MANIFEST]: json(manifest),
    [LIBRARY]: json(library),
    [SETTINGS]: json(input.settings),
  };
  for (const [name, content] of photos) {
    // Photos are JPEGs already: store them without compressing again.
    files[PHOTO_DIRECTORY + name] = [content, {level: 0}];
  }
  return zipSync(files);
};

// Reads and checks a backup file. Nothing is written anywhere.
export const readBackup = (bytes: Uint8Array): ReadBackupResult => {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    return {ok: false, reason: 'notBackup'};
  }
  const manifestJson = parseJson(files[MANIFEST]);
  if (!isRecord(manifestJson) || manifestJson.format !== BACKUP_FORMAT) {
    return {ok: false, reason: 'notBackup'};
  }
  const formatVersion = manifestJson.formatVersion;
  if (!isPositiveInteger(formatVersion)) {
    return {ok: false, reason: 'invalid'};
  }
  if (formatVersion > BACKUP_FORMAT_VERSION) {
    return {ok: false, reason: 'newer', formatVersion};
  }
  try {
    const raw = upgradeLibrary(parseJson(files[LIBRARY]), formatVersion);
    const photos = new Map<string, Uint8Array>();
    for (const [path, content] of Object.entries(files)) {
      if (path.startsWith(PHOTO_DIRECTORY) && path !== PHOTO_DIRECTORY) {
        photos.set(path.slice(PHOTO_DIRECTORY.length), content);
      }
    }
    const library = parseLibrary(raw, (name) => photos.has(name));
    const createdAt = manifestJson.createdAt;
    const appVersion = manifestJson.appVersion;
    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      formatVersion,
      appVersion: typeof appVersion === 'string' ? appVersion : '',
      createdAt:
        typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt))
          ? createdAt
          : '',
      locos: library.locos.length,
      consists: library.consists.length,
      photos: photoNames(library).length,
    };
    return {
      ok: true,
      backup: {
        manifest,
        library,
        photos,
        settings: parseSettings(parseJson(files[SETTINGS])),
      },
    };
  } catch {
    return {ok: false, reason: 'invalid'};
  }
};

// Brings library.json of an older format version up to the current one.
// Version 1 is the first; later versions add their steps here.
const upgradeLibrary = (raw: unknown, _formatVersion: number): unknown => raw;

class InvalidBackup extends Error {}

const fail = (what: string): never => {
  throw new InvalidBackup(what);
};

const parseJson = (content: Uint8Array | undefined): unknown => {
  if (content === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(strFromU8(content));
  } catch {
    return undefined;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const record = (value: unknown, what: string): Record<string, unknown> =>
  isRecord(value) ? value : fail(what);

const array = (value: unknown, what: string): unknown[] =>
  Array.isArray(value) ? value : fail(what);

const text = (value: unknown, what: string): string =>
  typeof value === 'string' ? value : fail(what);

const finite = (value: unknown, what: string): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fail(what);

const integer = (value: unknown, what: string): number =>
  Number.isInteger(value) ? (value as number) : fail(what);

const flag = (value: unknown, what: string): boolean =>
  typeof value === 'boolean' ? value : fail(what);

const parseFunction = (value: unknown): LocoFunction => {
  const fn = record(value, 'function');
  return {
    number: integer(fn.number, 'function number'),
    name: text(fn.name, 'function name'),
    icon: text(fn.icon, 'function icon'),
    momentary: flag(fn.momentary, 'function momentary'),
    slot: integer(fn.slot, 'function slot'),
  };
};

const parseSpeedTime = (value: unknown): SpeedTime => {
  const time = record(value, 'speed time');
  return {
    step: integer(time.step, 'speed time step'),
    seconds: finite(time.seconds, 'speed time seconds'),
  };
};

const parsePhoto = (
  value: unknown,
  hasPhoto: (name: string) => boolean,
): string | null =>
  // A photo missing from the file is dropped, not an error.
  typeof value === 'string' && hasPhoto(value) ? value : null;

const parseLoco = (
  value: unknown,
  hasPhoto: (name: string) => boolean,
): Loco => {
  const loco = record(value, 'loco');
  const details = record(loco.details, 'loco details');
  const speedSteps = loco.speedSteps;
  const speedDisplay = loco.speedDisplay;
  const parsed: Loco = {
    id: isPositiveInteger(loco.id) ? loco.id : fail('loco id'),
    name: text(loco.name, 'loco name'),
    address: integer(loco.address, 'loco address'),
    speedSteps:
      speedSteps === 14 || speedSteps === 28 || speedSteps === 128
        ? speedSteps
        : fail('speed steps'),
    maxSpeed: integer(loco.maxSpeed, 'top speed'),
    speedDisplay:
      speedDisplay === 'kmh' ||
      speedDisplay === 'step' ||
      speedDisplay === 'mph'
        ? speedDisplay
        : fail('speed display'),
    acceleration: finite(loco.acceleration, 'acceleration'),
    braking: finite(loco.braking, 'braking'),
    photo: parsePhoto(loco.photo, hasPhoto),
    notes: text(loco.notes, 'notes'),
    details: {
      fullName: text(details.fullName, 'full name'),
      railway: text(details.railway, 'railway'),
      articleNumber: text(details.articleNumber, 'article number'),
      decoderType: text(details.decoderType, 'decoder type'),
      buildYear: text(details.buildYear, 'build year'),
    },
    functions: array(loco.functions, 'functions').map(parseFunction),
    speedTimes: array(loco.speedTimes, 'speed times').map(parseSpeedTime),
  };
  if (validateDraft(parsed).length > 0) {
    fail(`loco ${parsed.id}`);
  }
  return parsed;
};

const parseMember = (value: unknown): ConsistMember => {
  const member = record(value, 'member');
  return {
    locoId: integer(member.locoId, 'member loco'),
    reversed: flag(member.reversed, 'member direction'),
    speedOffset: integer(member.speedOffset, 'member offset'),
  };
};

const parseConsist = (
  value: unknown,
  hasPhoto: (name: string) => boolean,
): Consist => {
  const consist = record(value, 'consist');
  const parsed: Consist = {
    id: isPositiveInteger(consist.id) ? consist.id : fail('consist id'),
    name: text(consist.name, 'consist name'),
    photo: parsePhoto(consist.photo, hasPhoto),
    members: array(consist.members, 'members').map(parseMember),
  };
  if (validateConsistDraft(parsed).length > 0) {
    fail(`consist ${parsed.id}`);
  }
  return parsed;
};

const parseRef = (value: unknown): VehicleRef => {
  const ref = record(value, 'order entry');
  return {
    kind:
      ref.kind === 'loco' || ref.kind === 'consist'
        ? ref.kind
        : fail('order kind'),
    id: integer(ref.id, 'order id'),
  };
};

const unique = (ids: number[]): boolean => new Set(ids).size === ids.length;

// Checks library.json completely, so a restore never stores half-valid data.
export const parseLibrary = (
  raw: unknown,
  hasPhoto: (name: string) => boolean,
): LibrarySnapshot => {
  const library = record(raw, 'library');
  const locos = array(library.locos, 'locos').map((loco) =>
    parseLoco(loco, hasPhoto),
  );
  const consists = array(library.consists, 'consists').map((consist) =>
    parseConsist(consist, hasPhoto),
  );
  const order = array(library.order, 'order').map(parseRef);
  if (!unique(locos.map((loco) => loco.id))) {
    fail('duplicate loco id');
  }
  if (!unique(consists.map((consist) => consist.id))) {
    fail('duplicate consist id');
  }
  const locoIds = new Set(locos.map((loco) => loco.id));
  const consistIds = new Set(consists.map((consist) => consist.id));
  if (
    consists.some((consist) =>
      consist.members.some((member) => !locoIds.has(member.locoId)),
    )
  ) {
    fail('consist member missing');
  }
  // Unknown or repeated order entries are dropped; replaceLibrary puts
  // vehicles missing from the order at the end.
  const seen = new Set<string>();
  const cleanOrder = order.filter((ref) => {
    const key = `${ref.kind}:${ref.id}`;
    const known =
      ref.kind === 'loco' ? locoIds.has(ref.id) : consistIds.has(ref.id);
    if (!known || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return {locos, consists, order: cleanOrder};
};

const parseSettings = (raw: unknown): SettingsBackup | null =>
  isRecord(raw) &&
  typeof raw.version === 'number' &&
  Number.isInteger(raw.version) &&
  isRecord(raw.state)
    ? {version: raw.version, state: raw.state}
    : null;
