import {create} from 'zustand';
import type {LinkStatus} from '../driverLink/LinkClient';
import type {LineChoice, LinkLine, MessageBody} from '../driverLink/protocol';

// What the driver link shows: Lever's view (lines, strips, line status,
// driver views, notices), the link status and the driver's line per
// throttle. Written only by LinkService; the UI reads it. Driving never
// reads it.

export type Strip = MessageBody<'strip'>;
export type LineStatus = MessageBody<'lineStatus'>;
export type DriverView = MessageBody<'driverView'>;
export type Notice = MessageBody<'notice'> & {receivedAt: number};

export type LinkLogEntry = {
  at: number;
  direction: 'in' | 'out' | 'info';
  text: string;
};

// Kept for the detail sheet and the debug screen.
export const MAX_NOTICES = 20;
export const MAX_LINK_LOG = 200;

export type LinkStoreState = {
  status: LinkStatus;
  lines: {version: string; list: LinkLine[]} | null;
  // By lead DCC address.
  strips: Partial<Record<number, Strip>>;
  // By lineStatusKey(lineId, directionId).
  lineStatus: Partial<Record<string, LineStatus>>;
  // By DCC address.
  driverViews: Partial<Record<number, DriverView>>;
  // Latest first.
  notices: Notice[];
  // The driver's line per throttle slot (null: no line).
  choices: (LineChoice | null)[];
  // Raw link traffic, only while the protocol log is on.
  log: LinkLogEntry[];
};

export const lineStatusKey = (lineId: string, directionId?: string): string =>
  `${lineId}|${directionId ?? ''}`;

export const OFF_STATUS: LinkStatus = {state: 'off', capabilities: []};

// Everything that came from Lever, cleared on a reset.
export const EMPTY_LEVER_VIEW = {
  lines: null,
  strips: {},
  lineStatus: {},
  driverViews: {},
  notices: [],
} satisfies Partial<LinkStoreState>;

export const useLinkStore = create<LinkStoreState>(() => ({
  status: OFF_STATUS,
  ...EMPTY_LEVER_VIEW,
  choices: [null, null],
  log: [],
}));
