import {create} from 'zustand';
import {DisplayedLoco} from '../driving/locoIntent';

export type LiveLoco = DisplayedLoco & {
  // Another controller is also driving this loco (brief §6.3).
  shared: boolean;
  // When another controller last changed speed or direction (0 = never).
  foreignDriveAt: number;
  // Per source (a throttle's id, or FOREIGN_SOURCE for another controller),
  // how many drive commands it has given this loco while on screen.
  drivenBy: Readonly<Record<string, number>>;
};

type LocoStoreState = {
  // Locos currently shown on screen, by address. Written only by
  // DriveController.
  locos: Partial<Record<number, LiveLoco>>;
};

export const useLocoStore = create<LocoStoreState>(() => ({locos: {}}));

export const useLiveLoco = (address: number | null): LiveLoco | undefined =>
  useLocoStore((state) =>
    address === null ? undefined : state.locos[address],
  );
