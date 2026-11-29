import {LANGUAGES} from '../../strings';
import {LinkStatus} from '../LinkClient';
import {linkStatusLines, shortLinkId} from '../linkStatusText';

const text = LANGUAGES.en.controlStation;
const NOW = 1_000_000;
const on = {
  link: {enabled: true, host: '192.168.0.50'},
  deviceId: 'thr-a-12345678',
};

const lines = (status: Partial<LinkStatus>, settings = on) =>
  linkStatusLines(
    {state: 'off', capabilities: [], ...status},
    settings,
    NOW,
    text,
  );

describe('link status line', () => {
  it('says why the link is off', () => {
    expect(lines({}, {...on, link: {enabled: false, host: 'x'}})).toEqual([
      'Off',
    ]);
    expect(lines({}, {...on, link: {enabled: true, host: ' '}})).toEqual([
      'Off: no IP address set',
    ]);
    expect(lines({}, {...on, deviceId: ''})).toEqual([
      'Off: this phone has no id',
    ]);
  });

  it('says why nothing answers', () => {
    expect(lines({state: 'trying'})).toEqual(['No control station answering']);
    expect(lines({state: 'trying', reason: 'socket'})).toEqual([
      'Could not open the network connection',
    ]);
    expect(lines({state: 'refused', reason: 'tooManyClients'})).toEqual([
      'The control station has too many phones connected',
    ]);
    expect(
      lines({state: 'versionMismatch', update: 'throttle', version: [2, 0]}),
    ).toEqual([
      'Update needed: this Throttle is older than the control station',
      'Protocol 2.0',
    ]);
  });

  it('names Lever, the project, the protocol and when it was last heard', () => {
    expect(
      lines({
        state: 'connected',
        lever: {instanceId: 'lvr-x-12345678', appVersion: '0.4.0'},
        project: {id: 'prj-mhq8gg07-2y8a86xs5w', name: 'Club layout'},
        version: [1, 0],
        lastHeardAt: NOW - 2400,
        centralUnit: 'interrupted',
      }),
    ).toEqual([
      'Connected',
      'Lever 0.4.0',
      'Project Club layout (prj…a86xs5w)',
      'Protocol 1.0',
      'Last heard 2 s ago',
      'Its central-unit connection is interrupted',
    ]);
  });

  it('shows stale data as stale', () => {
    expect(lines({state: 'stale', lastHeardAt: NOW - 9000})[0]).toBe(
      'No data for 9 s',
    );
  });

  it('shortens long ids only', () => {
    expect(shortLinkId('prj-mhq8gg07-2y8a86xs5w')).toBe('prj…a86xs5w');
    expect(shortLinkId('short-id')).toBe('short-id');
  });
});
