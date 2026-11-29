import {libraryDatabase, LibraryService} from '../../library/LibraryService';
import {useLibraryStore} from '../../store/libraryStore';
import {migrate, SCHEMA_VERSION} from '../migrations';
import {openTestDatabase} from '../testUtils/nodeSqlite';

// A library database as the released app (schema version 5, 0.2.6) leaves
// it: the schema is written out here rather than taken from MIGRATIONS, so
// a later migration is tested against the real old layout. Never change
// this fixture; add one for each new released version instead.
const VERSION_5_DATABASE = `
  CREATE TABLE locos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address INTEGER NOT NULL,
    speed_steps INTEGER NOT NULL DEFAULT 128,
    max_speed INTEGER NOT NULL DEFAULT 100,
    speed_display TEXT NOT NULL DEFAULT 'kmh',
    photo TEXT,
    notes TEXT NOT NULL DEFAULT '',
    full_name TEXT NOT NULL DEFAULT '',
    railway TEXT NOT NULL DEFAULT '',
    article_number TEXT NOT NULL DEFAULT '',
    decoder_type TEXT NOT NULL DEFAULT '',
    build_year TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL,
    acceleration REAL NOT NULL DEFAULT 5,
    braking REAL NOT NULL DEFAULT 5
  );
  CREATE TABLE loco_functions (
    loco_id INTEGER NOT NULL REFERENCES locos(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'none',
    momentary INTEGER NOT NULL DEFAULT 0,
    slot INTEGER NOT NULL,
    PRIMARY KEY (loco_id, number)
  );
  CREATE TABLE consists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    photo TEXT,
    position INTEGER NOT NULL
  );
  CREATE TABLE consist_members (
    consist_id INTEGER NOT NULL REFERENCES consists(id) ON DELETE CASCADE,
    loco_id INTEGER NOT NULL REFERENCES locos(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    reversed INTEGER NOT NULL DEFAULT 0,
    speed_offset INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (consist_id, loco_id)
  );
  CREATE TABLE loco_speed_times (
    loco_id INTEGER NOT NULL REFERENCES locos(id) ON DELETE CASCADE,
    step INTEGER NOT NULL,
    seconds REAL NOT NULL,
    PRIMARY KEY (loco_id, step)
  );
  INSERT INTO locos (id, name, address, speed_steps, max_speed, speed_display,
    photo, notes, full_name, railway, article_number, decoder_type,
    build_year, position, acceleration, braking)
  VALUES
    (1, 'Sr3', 3001, 128, 200, 'kmh', 'sr3.jpg', 'Note', 'Vectron', 'VR',
     '73999', 'Zimo', '2017', 1, 2.5, 4),
    (2, 'Dv12', 2501, 28, 125, 'step', NULL, '', '', '', '', '', '', 0, 5, 5);
  INSERT INTO loco_functions VALUES
    (1, 0, 'Light', 'light', 0, 0),
    (1, 2, 'Horn', 'horn', 1, 7);
  INSERT INTO loco_speed_times VALUES (1, 40, 12.5);
  INSERT INTO consists VALUES (1, 'Pair', 'pair.jpg', 2);
  INSERT INTO consist_members VALUES (1, 2, 0, 0, 0), (1, 1, 1, 1, -2);
  PRAGMA user_version = 5;
`;

describe('a database at the current released version', () => {
  it('still loads', async () => {
    const db = openTestDatabase();
    await db.execAsync(VERSION_5_DATABASE);
    await migrate(db);
    const row = await db.getFirstAsync<{user_version: number}>(
      'PRAGMA user_version',
    );
    expect(row?.user_version).toBe(SCHEMA_VERSION);

    const service = new LibraryService(Promise.resolve(libraryDatabase(db)), {
      copy: (name) => name,
      remove: () => undefined,
      read: async () => null,
      write: async () => 'written.jpg',
    });
    await service.load();
    const state = useLibraryStore.getState();
    expect(state.error).toBeNull();
    expect(state.order).toEqual([
      {kind: 'loco', id: 2},
      {kind: 'loco', id: 1},
      {kind: 'consist', id: 1},
    ]);
    expect(state.locos.find((loco) => loco.id === 1)).toEqual({
      id: 1,
      name: 'Sr3',
      address: 3001,
      speedSteps: 128,
      maxSpeed: 200,
      speedDisplay: 'kmh',
      acceleration: 2.5,
      braking: 4,
      photo: 'sr3.jpg',
      notes: 'Note',
      details: {
        fullName: 'Vectron',
        railway: 'VR',
        articleNumber: '73999',
        decoderType: 'Zimo',
        buildYear: '2017',
      },
      functions: [
        {number: 0, name: 'Light', icon: 'light', momentary: false, slot: 0},
        {number: 2, name: 'Horn', icon: 'horn', momentary: true, slot: 7},
      ],
      speedTimes: [{step: 40, seconds: 12.5}],
    });
    expect(state.locos.find((loco) => loco.id === 2)).toMatchObject({
      speedSteps: 28,
      speedDisplay: 'step',
      functions: [],
      speedTimes: [],
    });
    expect(state.consists).toEqual([
      {
        id: 1,
        name: 'Pair',
        photo: 'pair.jpg',
        members: [
          {locoId: 2, reversed: false, speedOffset: 0},
          {locoId: 1, reversed: true, speedOffset: -2},
        ],
      },
    ]);
  });
});
