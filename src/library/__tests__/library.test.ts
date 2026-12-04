import {
  defaultFunctions,
  MAX_SLOTS,
  nextFreeNumber,
  pageRows,
  slotAt,
  usedPages,
} from '../functionSlots';
import {functionIcon, isFunctionIconId} from '../icons';
import {MAX_RECENT, withoutRecent, withRecent} from '../recent';
import {shownSpeed} from '../speedDisplay';
import {emptyDetails, LocoDraft, LocoFunction} from '../types';
import {validateDraft} from '../validation';

const fn = (number: number, slot: number): LocoFunction => ({
  number,
  name: '',
  icon: 'none',
  momentary: false,
  slot,
});

describe('function slots', () => {
  it('numbers slots column by column, page by page (as the Roco export)', () => {
    expect(slotAt(0, 0, 0)).toBe(0);
    expect(slotAt(0, 5, 0)).toBe(5);
    expect(slotAt(0, 0, 1)).toBe(6);
    expect(slotAt(0, 5, 1)).toBe(11);
    expect(slotAt(1, 0, 0)).toBe(12);
    expect(slotAt(2, 5, 1)).toBe(35);
  });

  it('lays out the first page of the sample loco like the Roco app', () => {
    // From the Roco export: SBB Vectron 6503, positions 0..11 (4 is empty).
    const functions = [
      fn(0, 0),
      fn(24, 1),
      fn(1, 2),
      fn(23, 3),
      fn(27, 5),
      fn(8, 6),
      fn(25, 7),
      fn(22, 8),
      fn(2, 9),
      fn(3, 10),
      fn(26, 11),
    ];
    const numbers = pageRows(functions, 0).map((row) =>
      row.map((cell) => cell?.number ?? null),
    );
    // Same as driving_phone.PNG: left column F0 F24 F1 F23 (empty) F27.
    expect(numbers).toEqual([
      [0, 8],
      [24, 25],
      [1, 22],
      [23, 2],
      [null, 3],
      [27, 26],
    ]);
  });

  it('counts the pages in use', () => {
    expect(usedPages([])).toBe(1);
    expect(usedPages([fn(0, 0)])).toBe(1);
    expect(usedPages([fn(0, 0), fn(1, 12)])).toBe(2);
    expect(usedPages([fn(0, 35)])).toBe(3);
  });

  it('finds the lowest free function number', () => {
    expect(nextFreeNumber([])).toBe(0);
    expect(nextFreeNumber([fn(0, 0), fn(1, 1), fn(3, 2)])).toBe(2);
    const all = Array.from({length: 32}, (_, n) => fn(n, n));
    expect(nextFreeNumber(all)).toBeNull();
  });

  it('gives new locos F0..F12 with a light on F0', () => {
    const functions = defaultFunctions();
    expect(functions.map((f) => f.number)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(functions[0].icon).toBe('light');
    expect(functions.every((f) => f.slot < MAX_SLOTS)).toBe(true);
  });

  it('places default functions row by row, left then right', () => {
    const functions = defaultFunctions(29);
    const numbers = (page: number) =>
      pageRows(functions, page).map((row) =>
        row.map((cell) => cell?.number ?? null),
      );
    expect(numbers(0)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [8, 9],
      [10, 11],
    ]);
    expect(numbers(1)[0]).toEqual([12, 13]);
    expect(numbers(2)).toEqual([
      [24, 25],
      [26, 27],
      [28, null],
      [null, null],
      [null, null],
      [null, null],
    ]);
    expect(new Set(functions.map((f) => f.slot)).size).toBe(29);
  });
});

describe('speed display', () => {
  it('shows the speed step', () => {
    expect(shownSpeed(63, 128, 200, 'step')).toEqual({value: 63, unit: 'step'});
  });

  it('scales the step to the top speed in km/h', () => {
    expect(shownSpeed(126, 128, 200, 'kmh').value).toBe(200);
    expect(shownSpeed(63, 128, 200, 'kmh').value).toBe(100);
    expect(shownSpeed(14, 28, 140, 'kmh').value).toBe(70);
    expect(shownSpeed(0, 14, 140, 'kmh').value).toBe(0);
  });

  it('converts to mph', () => {
    expect(shownSpeed(126, 128, 160, 'mph').value).toBe(99);
  });
});

describe('draft validation', () => {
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
    functions: defaultFunctions(),
    ...overrides,
  });

  it('accepts a complete loco', () => {
    expect(validateDraft(draft())).toEqual([]);
  });

  it('needs a name, a DCC address and a sensible top speed', () => {
    expect(validateDraft(draft({name: '  '}))).toEqual(['nameMissing']);
    expect(validateDraft(draft({address: 0}))).toEqual(['addressInvalid']);
    expect(validateDraft(draft({address: 10240}))).toEqual(['addressInvalid']);
    expect(validateDraft(draft({maxSpeed: 0}))).toEqual(['maxSpeedInvalid']);
    expect(validateDraft(draft({maxSpeed: 12.5}))).toEqual(['maxSpeedInvalid']);
  });

  it('rejects duplicate or out-of-range functions and slots', () => {
    expect(validateDraft(draft({functions: [fn(0, 0), fn(0, 1)]}))).toEqual([
      'functionNumberDuplicate',
    ]);
    expect(validateDraft(draft({functions: [fn(32, 0)]}))).toEqual([
      'functionNumberInvalid',
    ]);
    expect(validateDraft(draft({functions: [fn(0, 3), fn(1, 3)]}))).toEqual([
      'functionSlotDuplicate',
    ]);
    expect(validateDraft(draft({functions: [fn(0, MAX_SLOTS)]}))).toEqual([
      'functionSlotInvalid',
    ]);
  });

  it('checks the time capture against the loco’s speed steps', () => {
    const times = (step: number, seconds: number) => [{step, seconds}];
    expect(validateDraft(draft({speedTimes: times(126, 5.5)}))).toEqual([]);
    for (const speedTimes of [
      times(0, 10),
      times(127, 10),
      times(20, 0),
      times(20, NaN),
      times(2.5, 10),
    ]) {
      expect(validateDraft(draft({speedTimes}))).toEqual(['speedTimeInvalid']);
    }
    expect(
      validateDraft(draft({speedSteps: 28, speedTimes: times(29, 10)})),
    ).toEqual(['speedTimeInvalid']);
    expect(
      validateDraft(
        draft({
          speedTimes: [
            {step: 20, seconds: 10},
            {step: 20, seconds: 11},
          ],
        }),
      ),
    ).toEqual(['speedTimeDuplicate']);
  });
});

describe('function icons', () => {
  it('knows its own ids and falls back for unknown ones', () => {
    expect(isFunctionIconId('horn')).toBe(true);
    expect(functionIcon('horn')).toBe('bullhorn');
    expect(functionIcon('none')).toBeNull();
    expect(isFunctionIconId('main_beam')).toBe(false);
    expect(functionIcon('main_beam')).toBeNull();
  });
});

describe('recent vehicles', () => {
  const loco = (id: number) => ({kind: 'loco' as const, id});
  const consist = (id: number) => ({kind: 'consist' as const, id});

  it('puts the latest first without duplicates', () => {
    expect(withRecent([loco(3), loco(2), loco(1)], loco(2))).toEqual([
      loco(2),
      loco(3),
      loco(1),
    ]);
    expect(withRecent([], consist(7))).toEqual([consist(7)]);
  });

  it('tells locos and consists apart', () => {
    expect(withRecent([loco(1)], consist(1))).toEqual([consist(1), loco(1)]);
  });

  it('keeps at most the limit', () => {
    const many = Array.from({length: MAX_RECENT}, (_, i) => loco(i));
    expect(withRecent(many, loco(99))).toHaveLength(MAX_RECENT);
    expect(withRecent(many, loco(99))[0]).toEqual(loco(99));
  });

  it('keeps one entry per plain address, with its latest speed steps', () => {
    const address = (number: number, speedSteps: 14 | 28 | 128 = 128) => ({
      kind: 'address' as const,
      address: number,
      speedSteps,
    });
    expect(
      withRecent([address(3), loco(3), address(5)], address(3, 28)),
    ).toEqual([address(3, 28), loco(3), address(5)]);
    expect(withoutRecent([address(4), loco(4)], loco(4))).toEqual([address(4)]);
  });

  it('forgets deleted entries', () => {
    expect(withoutRecent([loco(4), consist(4), loco(6)], loco(4))).toEqual([
      consist(4),
      loco(6),
    ]);
  });
});
