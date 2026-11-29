import {Consist, emptyDetails, Loco} from '../../library/types';
import {LiveLoco} from '../../store/locoStore';
import {
  DeclarationInput,
  helloThrottles,
  locosBody,
  locosDigest,
  locoStates,
} from '../declarations';
import {MESSAGE_SCHEMAS} from '../protocol';

const loco = (id: number, address: number, overrides: Partial<Loco> = {}) =>
  ({
    id,
    name: `Loco ${address}`,
    address,
    speedSteps: 128,
    maxSpeed: 140,
    speedDisplay: 'kmh',
    acceleration: 5,
    braking: 6,
    photo: null,
    notes: '',
    details: emptyDetails(),
    functions: [],
    speedTimes: [],
    ...overrides,
  }) satisfies Loco;

const live = (overrides: Partial<LiveLoco> = {}): LiveLoco => ({
  known: true,
  speedSteps: 128,
  speed: 0,
  emergencyStop: false,
  forward: true,
  functions: [true, false, false],
  shared: false,
  foreignDriveAt: 0,
  pending: false,
  ...overrides,
});

const LOCOS = [
  loco(1, 3),
  loco(2, 44, {speedSteps: 28}),
  loco(3, 45, {name: 'Vectron'}),
];
const CONSISTS: Consist[] = [
  {
    id: 9,
    name: 'Double',
    photo: null,
    members: [
      {locoId: 2, reversed: false, speedOffset: 0},
      {locoId: 3, reversed: true, speedOffset: 2},
    ],
  },
];

const input = (
  overrides: Partial<DeclarationInput> = {},
): DeclarationInput => ({
  throttles: [
    {kind: 'library', locoId: 1},
    {kind: 'consist', consistId: 9},
  ],
  locos: LOCOS,
  consists: CONSISTS,
  live: {3: live(), 44: live(), 45: live()},
  choices: [{lineId: 'line-pun'}, null],
  share: {locoInfo: true, locoState: true, functions: true},
  ...overrides,
});

describe('hello throttles', () => {
  it('lists each throttle with its addresses, lead first, and line', () => {
    expect(helloThrottles(input())).toEqual([
      {slot: 0, addresses: [3], kind: 'loco', line: {lineId: 'line-pun'}},
      {slot: 1, addresses: [44, 45], kind: 'consist'},
    ]);
  });

  it('declares both throttles in split view', () => {
    // Split view shows both throttles, so both leads are watched (decided
    // by the user: both locos driven are sent to Lever).
    expect(
      helloThrottles(input({live: {3: live(), 44: live(), 45: live()}})).map(
        (t) => t.addresses[0],
      ),
    ).toEqual([3, 44]);
  });

  it('declares only throttles on screen', () => {
    // On a phone the second throttle is not shown: its locos are not
    // watched, so they are not in the live store.
    expect(
      helloThrottles(input({live: {3: live()}})).map((t) => t.slot),
    ).toEqual([0]);
  });

  it('declares a plain address as kind address', () => {
    expect(
      helloThrottles(
        input({
          throttles: [{kind: 'address', address: 7, speedSteps: 28}],
          live: {7: live()},
          choices: [null],
        }),
      ),
    ).toEqual([{slot: 0, addresses: [7], kind: 'address'}]);
  });

  it('is valid for the hello schema', () => {
    expect(
      MESSAGE_SCHEMAS.hello.shape.throttles.safeParse(helloThrottles(input()))
        .success,
    ).toBe(true);
  });
});

describe('locos', () => {
  it('has the figures of library locos and consists, sorted', () => {
    expect(locosBody(input())).toEqual({
      locos: [
        {
          address: 3,
          name: 'Loco 3',
          speedSteps: 128,
          maxSpeedKmh: 140,
          acceleration: 5,
          braking: 6,
        },
        expect.objectContaining({address: 44, speedSteps: 28}),
        expect.objectContaining({address: 45, name: 'Vectron'}),
      ],
      consists: [
        {
          lead: 44,
          members: [
            {address: 44, reversed: false},
            {address: 45, reversed: true},
          ],
        },
      ],
    });
  });

  it('never has a plain address (its figures are defaults)', () => {
    const body = locosBody(
      input({
        throttles: [{kind: 'address', address: 7, speedSteps: 128}],
        live: {7: live()},
      }),
    );
    expect(body).toEqual({locos: [], consists: []});
  });

  it('gives the same digest for the same locos, another for others', () => {
    const a = locosDigest(locosBody(input()));
    expect(locosDigest(locosBody(input()))).toBe(a);
    expect(
      locosDigest(
        locosBody(
          input({locos: [loco(1, 3, {braking: 9}), ...LOCOS.slice(1)]}),
        ),
      ),
    ).not.toBe(a);
    expect(a.length).toBeLessThanOrEqual(64);
  });
});

describe('loco states (contract 5.4)', () => {
  it('has the step in the loco’s own mode and the complete function set', () => {
    expect(
      locoStates(
        input({
          live: {
            3: live({speed: 64, forward: false}),
            44: live({speedSteps: 28, speed: 14}),
          },
        }),
      ),
    ).toEqual([
      {
        address: 3,
        speedSteps: 128,
        step: 64,
        eStop: false,
        forward: false,
        functions: {'0': true, '1': false, '2': false},
        confirmed: true,
      },
      expect.objectContaining({address: 44, speedSteps: 28, step: 14}),
    ]);
  });

  it('has step 0 in an emergency stop', () => {
    const [state] = locoStates(
      input({live: {3: live({emergencyStop: true, speed: 50})}}),
    );
    expect(state).toMatchObject({eStop: true, step: 0});
  });

  it('is unconfirmed while a local change is pending', () => {
    const [state] = locoStates(
      input({live: {3: live({pending: true, speed: 30})}}),
    );
    expect(state).toMatchObject({step: 30, confirmed: false});
  });

  it('leaves out a loco the phone knows nothing about yet', () => {
    expect(locoStates(input({live: {3: live({known: false})}}))).toEqual([]);
  });

  it('uses the configured mode until the central unit reports one', () => {
    const [state] = locoStates(
      input({
        throttles: [{kind: 'address', address: 7, speedSteps: 28}],
        live: {
          7: live({
            known: false,
            pending: true,
            speedSteps: undefined,
            speed: 10,
          }),
        },
      }),
    );
    expect(state).toMatchObject({speedSteps: 28, step: 10, confirmed: false});
  });

  it('leaves out functions when sharing them is off', () => {
    const [state] = locoStates(
      input({share: {locoInfo: true, locoState: true, functions: false}}),
    );
    expect(state.functions).toBeUndefined();
  });

  it('is valid for the locoState schema', () => {
    expect(
      MESSAGE_SCHEMAS.locoState.safeParse({states: locoStates(input())})
        .success,
    ).toBe(true);
  });
});
