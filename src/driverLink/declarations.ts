import type {Consist, Loco} from '../library/types';
import type {LiveLoco} from '../store/locoStore';
import type {ThrottleSelection} from '../store/throttleSelection';
import {
  Consist as LinkConsist,
  LineChoice,
  LocoFigures,
  LocoState,
  MAX_STEP,
  MessageBodyInput,
  textDigest,
} from './protocol';

// What Throttle declares to Lever (contract sections 5.2, 5.4), built from a
// snapshot of the stores. Pure: no store access, no sending.

export type ShareSettings = {
  locoInfo: boolean;
  locoState: boolean;
  functions: boolean;
};

export type DeclarationInput = {
  // settings.throttles, by slot.
  throttles: readonly ThrottleSelection[];
  locos: readonly Loco[];
  consists: readonly Consist[];
  // useLocoStore().locos: the locos shown on screen now.
  live: Partial<Record<number, LiveLoco>>;
  // The driver's line per slot (null: no line).
  choices: readonly (LineChoice | null)[];
  share: ShareSettings;
};

export type HelloThrottle = MessageBodyInput<'hello'>['throttles'][number];
export type LocosBody = {locos: LocoFigures[]; consists: LinkConsist[]};

// One throttle slot resolved from the library.
type SlotVehicle = {
  slot: number;
  kind: 'loco' | 'consist' | 'address';
  // Lead first.
  addresses: number[];
  // Library locos with real figures (none for a plain address).
  locos: Loco[];
  consist?: LinkConsist;
  // The configured speed-step mode per address, until the unit reports one.
  configuredSteps: Map<number, 14 | 28 | 128>;
};

const resolveSlot = (
  slot: number,
  selection: ThrottleSelection,
  locos: readonly Loco[],
  consists: readonly Consist[],
): SlotVehicle | null => {
  switch (selection.kind) {
    case 'library': {
      const loco = locos.find((entry) => entry.id === selection.locoId);
      return loco === undefined
        ? null
        : {
            slot,
            kind: 'loco',
            addresses: [loco.address],
            locos: [loco],
            configuredSteps: new Map([[loco.address, loco.speedSteps]]),
          };
    }
    case 'consist': {
      const consist = consists.find(
        (entry) => entry.id === selection.consistId,
      );
      if (consist === undefined) {
        return null;
      }
      const members = consist.members.flatMap((member) => {
        const loco = locos.find((entry) => entry.id === member.locoId);
        return loco === undefined ? [] : [{loco, reversed: member.reversed}];
      });
      if (members.length === 0) {
        return null;
      }
      return {
        slot,
        kind: 'consist',
        addresses: members.map((member) => member.loco.address),
        locos: members.map((member) => member.loco),
        consist: {
          lead: members[0].loco.address,
          members: members.map((member) => ({
            address: member.loco.address,
            reversed: member.reversed,
          })),
        },
        configuredSteps: new Map(
          members.map((member) => [
            member.loco.address,
            member.loco.speedSteps,
          ]),
        ),
      };
    }
    case 'address':
      return {
        slot,
        kind: 'address',
        addresses: [selection.address],
        locos: [],
        configuredSteps: new Map([[selection.address, selection.speedSteps]]),
      };
    case 'none':
      return null;
  }
};

// The throttles to declare: only those on screen now, i.e. whose lead loco
// is shown (the same rule as the central-unit subscriptions). A strip is
// created as soon as a loco is on a throttle screen (contract section 8).
export const declaredSlots = (input: DeclarationInput): SlotVehicle[] =>
  input.throttles.flatMap((selection, slot) => {
    const vehicle = resolveSlot(slot, selection, input.locos, input.consists);
    return vehicle !== null && input.live[vehicle.addresses[0]] !== undefined
      ? [vehicle]
      : [];
  });

export const helloThrottles = (input: DeclarationInput): HelloThrottle[] =>
  declaredSlots(input).map((vehicle) => {
    const line = input.choices[vehicle.slot] ?? null;
    return {
      slot: vehicle.slot,
      addresses: vehicle.addresses,
      kind: vehicle.kind,
      ...(line === null ? {} : {line}),
    };
  });

// The `locos` body: library locos and consist members on the declared
// throttles, with their figures. Plain addresses never appear (contract
// 5.2). Sorted, so the same locos always give the same digest.
export const locosBody = (input: DeclarationInput): LocosBody => {
  const figures = new Map<number, LocoFigures>();
  const consists = new Map<number, LinkConsist>();
  for (const vehicle of declaredSlots(input)) {
    for (const loco of vehicle.locos) {
      figures.set(loco.address, {
        address: loco.address,
        name: loco.name,
        speedSteps: loco.speedSteps,
        maxSpeedKmh: loco.maxSpeed,
        acceleration: loco.acceleration,
        braking: loco.braking,
      });
    }
    if (vehicle.consist !== undefined) {
      consists.set(vehicle.consist.lead, vehicle.consist);
    }
  }
  return {
    locos: [...figures.values()].sort((a, b) => a.address - b.address),
    consists: [...consists.values()].sort((a, b) => a.lead - b.lead),
  };
};

// hello.locosDigest: opaque, compared only for equality (contract 5.2).
export const locosDigest = (body: LocosBody): string =>
  textDigest(JSON.stringify(body));

// The live state of every loco on the declared throttles (contract 5.4).
// A loco the phone knows nothing about yet (no report, no local change) is
// left out. Functions only when sharing them is on.
export const locoStates = (input: DeclarationInput): LocoState[] => {
  const states = new Map<number, LocoState>();
  for (const vehicle of declaredSlots(input)) {
    for (const address of vehicle.addresses) {
      const live = input.live[address];
      if (live === undefined || (!live.known && !live.pending)) {
        continue;
      }
      const speedSteps =
        live.speedSteps ?? vehicle.configuredSteps.get(address) ?? 128;
      const step = live.emergencyStop
        ? 0
        : Math.max(0, Math.min(MAX_STEP[speedSteps], Math.round(live.speed)));
      const state: LocoState = {
        address,
        speedSteps,
        step,
        eStop: live.emergencyStop,
        forward: live.forward,
        confirmed: live.known && !live.pending,
      };
      if (input.share.functions) {
        state.functions = functionSet(live.functions);
      }
      states.set(address, state);
    }
  }
  return [...states.values()].sort((a, b) => a.address - b.address);
};

// The complete set of known functions, on and off: {"0": true, "1": false}.
const functionSet = (
  functions: readonly boolean[],
): Record<string, boolean> => {
  const set: Record<string, boolean> = {};
  functions.forEach((on, index) => {
    if (typeof on === 'boolean' && index <= 31) {
      set[String(index)] = on;
    }
  });
  return set;
};

// A key that changes exactly when a loco state's content changes.
export const stateKey = (state: LocoState): string =>
  JSON.stringify([
    state.speedSteps,
    state.step,
    state.eStop,
    state.forward,
    state.confirmed,
    state.functions ?? null,
  ]);
