import type {Strings} from '../strings';
import type {LinkStatus} from './LinkClient';
import type {LinkSettings} from './linkSettings';

// A short form of a project id for display: `prj…a86xs5w`.
export const shortLinkId = (id: string): string =>
  id.length <= 12 ? id : `${id.slice(0, 3)}…${id.slice(-7)}`;

const seconds = (now: number, at: number | undefined): number =>
  at === undefined ? 0 : Math.max(0, Math.round((now - at) / 1000));

// The live status of the link, one fact per line (Settings → Control
// station): the Lever and project, protocol version, when last heard, or why
// nothing answers. Never claims more than the status says.
export const linkStatusLines = (
  status: LinkStatus,
  settings: {link: Pick<LinkSettings, 'enabled' | 'host'>; deviceId: string},
  now: number,
  text: Strings['controlStation'],
): string[] => {
  const {states} = text;
  if (!settings.link.enabled) {
    return [states.off];
  }
  if (settings.link.host.trim() === '') {
    return [states.noHost];
  }
  if (settings.deviceId === '') {
    return [states.noDeviceId];
  }
  const details = (): string[] => [
    ...(status.lever === undefined
      ? []
      : [text.lever(status.lever.appVersion)]),
    ...(status.project === undefined
      ? []
      : [text.project(status.project.name, shortLinkId(status.project.id))]),
    ...(status.version === undefined
      ? []
      : [text.protocol(status.version.join('.'))]),
  ];
  switch (status.state) {
    case 'off':
      return [states.off];
    case 'trying':
      return [status.reason === 'socket' ? states.socket : states.trying];
    case 'connected':
      return [
        states.connected,
        ...details(),
        text.heard(seconds(now, status.lastHeardAt)),
        ...(status.centralUnit === undefined
          ? []
          : [text.centralUnit[status.centralUnit]]),
      ];
    case 'stale':
      return [states.stale(seconds(now, status.lastHeardAt)), ...details()];
    case 'versionMismatch':
      return [
        status.update === 'throttle'
          ? states.updateThrottle
          : states.updateLever,
        ...(status.version === undefined
          ? []
          : [text.protocol(status.version.join('.'))]),
      ];
    case 'refused':
      return [
        status.reason === 'tooManyClients'
          ? states.tooManyClients
          : states.notAllowed,
      ];
  }
};
