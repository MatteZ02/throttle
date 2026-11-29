import {useSettingsStore} from '../../store/settingsStore';
import {ensureDeviceId, isDeviceId} from '../deviceId';

jest.mock('expo-sqlite/kv-store', () =>
  jest.requireActual('../../store/testUtils/memoryKvStore'),
);

const random = (count: number) => Uint8Array.from({length: count}, (_, i) => i);

describe('device id', () => {
  beforeEach(() => {
    useSettingsStore.setState({deviceId: ''});
  });

  it('is generated once and kept in settings', () => {
    const id = ensureDeviceId(random, () => 1000);
    expect(isDeviceId(id)).toBe(true);
    expect(useSettingsStore.getState().deviceId).toBe(id);
    expect(ensureDeviceId(random, () => 2000)).toBe(id);
  });

  it('replaces a damaged saved id', () => {
    useSettingsStore.setState({deviceId: 'garbage'});
    expect(isDeviceId(ensureDeviceId(random))).toBe(true);
  });

  it('stays empty without a random source', () => {
    expect(ensureDeviceId(null)).toBeNull();
    expect(useSettingsStore.getState().deviceId).toBe('');
  });
});

describe('device id format', () => {
  it('follows the contract (section 3)', () => {
    const now = Date.UTC(2026, 10, 29);
    useSettingsStore.setState({deviceId: ''});
    const id = ensureDeviceId(random, () => now) ?? '';
    const [prefix, time, part] = id.split('-');
    expect(prefix).toBe('thr');
    expect(parseInt(time, 36)).toBe(now);
    expect(part.length).toBeGreaterThanOrEqual(8);
  });

  it('accepts ids made before the package (12 random characters)', () => {
    expect(isDeviceId('thr-mx0uswjr-cqo01wyx07jw')).toBe(true);
    expect(isDeviceId('lvr-mx0uswjr-cqo01wyx07jw')).toBe(false);
    expect(isDeviceId(42)).toBe(false);
  });
});
