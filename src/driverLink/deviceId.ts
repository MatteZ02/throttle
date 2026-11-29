import {useSettingsStore} from '../store/settingsStore';
import {isLinkId, newLinkId, RandomBytes} from './protocol';

export const isDeviceId = (value: unknown): value is string =>
  typeof value === 'string' && isLinkId(value, 'thr');

// The phone's device id (contract section 3): generated once per
// installation and kept in settings. Returns the id, or null if no random
// source is available (the link then stays off).
export const ensureDeviceId = (
  randomBytes: RandomBytes | null,
  now: () => number = Date.now,
): string | null => {
  const {deviceId, update} = useSettingsStore.getState();
  if (isDeviceId(deviceId)) {
    return deviceId;
  }
  if (randomBytes === null) {
    return null;
  }
  const id = newLinkId('thr', now(), randomBytes);
  update({deviceId: id});
  return id;
};
