import {Consist, Loco, VehicleRef} from '../library/types';
import {SqlDatabase} from './database';
import {ConsistRepository} from './consistRepository';
import {LocoRepository} from './locoRepository';
import {vehicleOrder} from './vehicleOrder';

// The whole vehicle library at once, for backups: every loco and consist
// with its id, and the shared list order.
export type LibrarySnapshot = {
  locos: Loco[];
  consists: Consist[];
  order: VehicleRef[];
};

export const readLibrarySnapshot = async (
  db: SqlDatabase,
): Promise<LibrarySnapshot> => ({
  locos: await new LocoRepository(db).list(),
  consists: await new ConsistRepository(db).list(),
  order: await vehicleOrder(db),
});

const deleteEverything = async (db: SqlDatabase): Promise<void> => {
  await db.runAsync('DELETE FROM consist_members');
  await db.runAsync('DELETE FROM consists');
  await db.runAsync('DELETE FROM loco_speed_times');
  await db.runAsync('DELETE FROM loco_functions');
  await db.runAsync('DELETE FROM locos');
};

// Deletes every loco and consist in one transaction.
export const deleteLibrary = async (db: SqlDatabase): Promise<void> => {
  await db.withTransactionAsync(() => deleteEverything(db));
};

// Replaces the whole library with the snapshot in one transaction, keeping
// the snapshot's ids, so throttle selections saved with it stay valid. If
// any statement fails, the transaction rolls back and the library is left as
// it was. Positions follow `order`; entries missing from it go to the end.
export const replaceLibrary = async (
  db: SqlDatabase,
  snapshot: LibrarySnapshot,
): Promise<void> => {
  const position = new Map<string, number>();
  for (const [index, ref] of snapshot.order.entries()) {
    position.set(`${ref.kind}:${ref.id}`, index);
  }
  let next = snapshot.order.length;
  const positionOf = (ref: VehicleRef) =>
    position.get(`${ref.kind}:${ref.id}`) ?? next++;

  await db.withTransactionAsync(async () => {
    await deleteEverything(db);
    for (const loco of snapshot.locos) {
      await db.runAsync(
        `INSERT INTO locos (id, name, address, speed_steps, max_speed,
           speed_display, photo, notes, full_name, railway, article_number,
           decoder_type, build_year, acceleration, braking, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        loco.id,
        loco.name,
        loco.address,
        loco.speedSteps,
        loco.maxSpeed,
        loco.speedDisplay,
        loco.photo,
        loco.notes,
        loco.details.fullName,
        loco.details.railway,
        loco.details.articleNumber,
        loco.details.decoderType,
        loco.details.buildYear,
        loco.acceleration,
        loco.braking,
        positionOf({kind: 'loco', id: loco.id}),
      );
      for (const fn of loco.functions) {
        await db.runAsync(
          `INSERT INTO loco_functions (loco_id, number, name, icon, momentary,
             slot)
           VALUES (?, ?, ?, ?, ?, ?)`,
          loco.id,
          fn.number,
          fn.name,
          fn.icon,
          fn.momentary ? 1 : 0,
          fn.slot,
        );
      }
      for (const time of loco.speedTimes) {
        await db.runAsync(
          'INSERT INTO loco_speed_times (loco_id, step, seconds) VALUES (?, ?, ?)',
          loco.id,
          time.step,
          time.seconds,
        );
      }
    }
    for (const consist of snapshot.consists) {
      await db.runAsync(
        'INSERT INTO consists (id, name, photo, position) VALUES (?, ?, ?, ?)',
        consist.id,
        consist.name,
        consist.photo,
        positionOf({kind: 'consist', id: consist.id}),
      );
      for (const [index, member] of consist.members.entries()) {
        await db.runAsync(
          `INSERT INTO consist_members (consist_id, loco_id, position,
             reversed, speed_offset)
           VALUES (?, ?, ?, ?, ?)`,
          consist.id,
          member.locoId,
          index,
          member.reversed ? 1 : 0,
          member.speedOffset,
        );
      }
    }
  });
};
