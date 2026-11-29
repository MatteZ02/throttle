import type {TransportHandlers, UdpTransport} from '../../connection/transport';
import {decodeUtf8, encodeUtf8} from '../utf8';
import {FakeLever, Peer} from './fakeLever';

const PHONE: Peer = {address: '192.168.0.77', port: 50123};

// Connects the link client to an in-process FakeLever, synchronously.
// `dropOutgoing` / `dropIncoming` lose datagrams; `sent` records the
// phone's datagrams as text.
export class FakeLinkTransport implements UdpTransport {
  sent: string[] = [];
  closed = false;
  host = '';
  port = 0;
  failOpen = false;
  dropOutgoing = false;
  dropIncoming = false;
  // Return false to lose that incoming datagram.
  filterIncoming: ((text: string) => boolean) | null = null;
  private handlers: TransportHandlers | null = null;

  constructor(private readonly lever: FakeLever | null) {}

  async open(
    host: string,
    port: number,
    handlers: TransportHandlers,
  ): Promise<void> {
    if (this.failOpen) {
      throw new Error('open failed');
    }
    this.host = host;
    this.port = port;
    this.handlers = handlers;
  }

  send(data: Uint8Array): void {
    if (this.closed) {
      return;
    }
    const text = decodeUtf8(data);
    this.sent.push(text);
    if (!this.dropOutgoing) {
      this.lever?.receive(text, PHONE);
    }
  }

  close(): void {
    this.closed = true;
    this.handlers = null;
  }

  // A datagram from Lever (or anyone at its address).
  deliver(text: string): void {
    if (this.filterIncoming !== null && !this.filterIncoming(text)) {
      return;
    }
    if (!this.dropIncoming && !this.closed) {
      this.handlers?.onMessage(encodeUtf8(text));
    }
  }

  // The phone's datagrams of one type, parsed.
  sentOf(type: string): {seq: number; rel?: boolean; body: unknown}[] {
    return this.sent
      .map(
        (text) =>
          JSON.parse(text) as {
            t: string;
            seq: number;
            rel?: boolean;
            body: unknown;
          },
      )
      .filter((envelope) => envelope.t === type);
  }

  takeSent(): string[] {
    const sent = this.sent;
    this.sent = [];
    return sent;
  }
}

// A FakeLever wired to the transports the client creates (the newest one
// receives Lever's datagrams).
export const fakeLeverSetup = (options: {now: () => number}) => {
  const transports: FakeLinkTransport[] = [];
  const lever = new FakeLever({
    now: options.now,
    send: (text) => {
      transports[transports.length - 1]?.deliver(text);
    },
  });
  const createTransport = () => {
    const transport = new FakeLinkTransport(lever);
    transports.push(transport);
    return transport;
  };
  const current = () => transports[transports.length - 1];
  return {lever, transports, createTransport, current};
};
