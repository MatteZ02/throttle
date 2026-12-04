import {SpeedSteps} from '../protocol';
import {sameVehicle, VehicleRef} from './types';

// Recently driven locos, consists and plain addresses (not in the library)
// for the quick-switch strip (brief §6.5).
export const MAX_RECENT = 10;

export type RecentAddress = {
  kind: 'address';
  address: number;
  speedSteps: SpeedSteps;
};

export type RecentEntry = VehicleRef | RecentAddress;

// A plain address is the same entry whatever its speed steps.
export const sameRecent = (a: RecentEntry, b: RecentEntry): boolean =>
  a.kind === 'address' || b.kind === 'address'
    ? a.kind === 'address' && b.kind === 'address' && a.address === b.address
    : sameVehicle(a, b);

// Moves the entry to the front, without duplicates, keeping at most the limit.
export const withRecent = (
  recent: RecentEntry[],
  entry: RecentEntry,
  limit = MAX_RECENT,
): RecentEntry[] =>
  [entry, ...recent.filter((other) => !sameRecent(other, entry))].slice(
    0,
    limit,
  );

export const withoutRecent = (
  recent: RecentEntry[],
  ref: VehicleRef,
): RecentEntry[] => recent.filter((entry) => !sameRecent(entry, ref));
