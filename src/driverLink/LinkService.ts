import type {UdpTransport} from '../connection/transport';
import {useLibraryStore} from '../store/libraryStore';
import {
  EMPTY_LEVER_VIEW,
  lineStatusKey,
  LinkLogEntry,
  MAX_LINK_LOG,
  MAX_NOTICES,
  useLinkStore,
} from '../store/linkStore';
import {useLocoStore} from '../store/locoStore';
import {Settings, useSettingsStore} from '../store/settingsStore';
import {
  DeclarationInput,
  declaredSlots,
  helloThrottles,
  locosBody,
  locosDigest,
  locoStates,
} from './declarations';
import {LinkClient, LinkConfig} from './LinkClient';
import type {LineChoice} from './protocol';

// The link's configuration from the settings, or null while it is off (off,
// no IP, or no device id): no socket is opened then.
export const linkConfig = (
  settings: Pick<Settings, 'link' | 'deviceId'>,
  appVersion: string,
): LinkConfig | null => {
  const {link, deviceId} = settings;
  if (!link.enabled || link.host.trim() === '' || deviceId === '') {
    return null;
  }
  return {
    host: link.host.trim(),
    port: link.port,
    deviceId,
    driverName: link.driverName,
    appVersion,
    share: {
      locoInfo: link.shareLocoInfo,
      locoState: link.shareLocoState,
      functions: link.shareFunctions,
    },
    helloIntervalS: link.helloIntervalS,
    staleAfterS: link.staleAfterS,
    retryMinS: link.retryMinS,
    retryMaxS: link.retryMaxS,
    stateRatePerS: link.stateRatePerS,
  };
};

// Connects the link client to the app: it watches the stores (never
// changes them, except the link store) and passes the declarations on.
// Nothing in driving or the central-unit connection knows about it.
export class LinkService {
  readonly client: LinkClient;
  private unsubscribe: (() => void)[] = [];
  private configKey = '';
  private logging = false;

  constructor(
    createTransport: () => UdpTransport,
    private readonly appVersion: string,
    private readonly now: () => number = Date.now,
  ) {
    this.client = new LinkClient(createTransport, now);
  }

  start(): void {
    this.stop();
    this.unsubscribe = [
      ...this.bindClient(),
      useSettingsStore.subscribe(() => {
        this.update();
      }),
      useLibraryStore.subscribe(() => {
        this.update();
      }),
      useLocoStore.subscribe(() => {
        this.update();
      }),
      useLinkStore.subscribe((state, previous) => {
        if (state.choices !== previous.choices) {
          this.update();
        }
      }),
    ];
    this.update();
  }

  stop(): void {
    // Off first, so the store hears it (bye, cleared view, status off).
    this.client.configure(null);
    this.unsubscribe.forEach((stop) => {
      stop();
    });
    this.unsubscribe = [];
    this.configKey = '';
  }

  // App to the background / back to the foreground.
  suspend(): void {
    this.client.suspend();
  }

  resume(): void {
    this.client.resume();
  }

  // The protocol log toggle (debug screen) shows the raw link messages too.
  setLogging(enabled: boolean): void {
    this.logging = enabled;
    this.client.setLogging(enabled);
    if (!enabled) {
      useLinkStore.setState({log: []});
    }
  }

  // The driver picked or cleared the line of a throttle slot.
  chooseLine(slot: number, choice: LineChoice | null): void {
    const choices = [...useLinkStore.getState().choices];
    choices[slot] = choice;
    useLinkStore.setState({choices});
    const vehicle = declaredSlots(this.declarationInput()).find(
      (entry) => entry.slot === slot,
    );
    if (vehicle !== undefined) {
      this.client.setLine(vehicle.addresses[0], choice);
    }
  }

  private declarationInput(): DeclarationInput {
    const settings = useSettingsStore.getState();
    const library = useLibraryStore.getState();
    return {
      throttles: settings.throttles,
      locos: library.locos,
      consists: library.consists,
      live: useLocoStore.getState().locos,
      choices: useLinkStore.getState().choices,
      share: {
        locoInfo: settings.link.shareLocoInfo,
        locoState: settings.link.shareLocoState,
        functions: settings.link.shareFunctions,
      },
    };
  }

  private update(): void {
    // The link must never disturb the app: any failure here stays here.
    try {
      const config = linkConfig(useSettingsStore.getState(), this.appVersion);
      const key = JSON.stringify(config);
      if (key !== this.configKey) {
        this.configKey = key;
        this.client.configure(config);
      }
      if (config === null) {
        return;
      }
      const input = this.declarationInput();
      const locos = locosBody(input);
      this.client.declare({
        throttles: helloThrottles(input),
        locos,
        locosDigest: locosDigest(locos),
        states: config.share.locoState ? locoStates(input) : [],
      });
    } catch (error) {
      console.warn('Driver link update failed', error);
    }
  }

  private bindClient(): (() => void)[] {
    const {client} = this;
    return [
      client.on('status', (status) => {
        useLinkStore.setState({status});
      }),
      client.on('reset', () => {
        useLinkStore.setState(EMPTY_LEVER_VIEW);
      }),
      client.on('lines', (body) => {
        useLinkStore.setState({
          lines: {version: body.version, list: body.lines},
        });
      }),
      client.on('strip', (strip) => {
        useLinkStore.setState((state) => ({
          strips: {...state.strips, [strip.address]: strip},
        }));
      }),
      client.on('lineStatus', (status) => {
        useLinkStore.setState((state) => ({
          lineStatus: {
            ...state.lineStatus,
            [lineStatusKey(status.lineId, status.directionId)]: status,
          },
        }));
      }),
      client.on('driverView', (view) => {
        useLinkStore.setState((state) => ({
          driverViews: {...state.driverViews, [view.address]: view},
        }));
      }),
      client.on('notice', (notice) => {
        useLinkStore.setState((state) => ({
          notices: [notice, ...state.notices].slice(0, MAX_NOTICES),
        }));
      }),
      client.on('log', (entry) => {
        if (!this.logging) {
          return;
        }
        const logged: LinkLogEntry = {...entry, at: this.now()};
        useLinkStore.setState((state) => ({
          log: [...state.log, logged].slice(-MAX_LINK_LOG),
        }));
      }),
    ];
  }
}
