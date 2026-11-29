// TEST-ONLY fake Lever for the driver link, on the network: start it on the
// PC and point Throttle at it (the emulator reaches the PC as 10.0.2.2).
//
//   npm run fake-lever                 (UDP 21110 on all addresses)
//   node scripts/fake-lever.mjs --port=21110 --lines=20 --version=1.0
//
// Type commands while it runs (help lists them). Built on the same core as
// the Jest tests (src/driverLink/testUtils/fakeLever.ts), which Node 24 runs
// directly.
import {Buffer} from 'node:buffer';
import dgram from 'node:dgram';
import process from 'node:process';
import readline from 'node:readline';
import {
  DEFAULT_LINES,
  FakeLever,
  manyLines,
  sampleDriverView,
} from '../src/driverLink/testUtils/fakeLever.ts';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
    return [key, value];
  }),
);
const port = Number(args.port ?? 21110);
const host = args.host ?? '0.0.0.0';

const socket = dgram.createSocket('udp4');
const lever = new FakeLever({
  send: (text, to) => {
    socket.send(Buffer.from(text, 'utf8'), to.port, to.address);
  },
  refreshIntervalMs: Number(args.refresh ?? 2000),
});
if (args.lines !== undefined) {
  lever.setLines(manyLines(Number(args.lines)));
}
if (args.version !== undefined) {
  lever.version = args.version.split('.').map(Number);
}

const quiet = args.quiet === 'true';
socket.on('message', (message, remote) => {
  const text = message.toString('utf8');
  if (!quiet) {
    let type = '?';
    try {
      type = JSON.parse(text).t;
    } catch {
      type = 'not JSON';
    }
    console.log(`<< ${remote.address}:${remote.port} ${type}`);
  }
  lever.receive(text, {address: remote.address, port: remote.port});
});

const HELP = `Commands:
  status                         phones and strips
  edit <address> <lineId|none> [directionId]
                                 operator changes a strip's line (reliable)
  conflict <address> [stopped]   loco data conflict (stopped: automation stopped)
  train <address> [auto] [controlled]   Lever has a train for this loco
  notrain <address>              no train any more
  central connected|interrupted|lost    Lever's own central-unit state
  silent on|off                  answer nothing / answer again
  restart                        new session: Lever's memory is reset
  version <major>.<minor>        e.g. 1.5 (newer minor), 2.0 / 0.9 (mismatch)
  refuse <code>|off              e.g. refuse tooManyClients
  garbage                        send invalid datagrams to every phone
  lines <count>|default          many lines (sent in parts) or the 3 samples
  quit`;

const commands = {
  help: () => console.log(HELP),
  status: () => {
    for (const phone of lever.phones.values()) {
      console.log(
        `phone ${phone.deviceId} ${phone.driverName ?? ''} at ${phone.peer.address}:${phone.peer.port}`,
      );
    }
    for (const strip of lever.strips.values()) {
      console.log(
        `strip ${strip.address} [${strip.addresses.join(',')}] line ${strip.line?.lineId ?? '-'}${strip.line?.directionId ? `/${strip.line.directionId}` : ''} by ${strip.lineSetBy ?? '-'}`,
      );
    }
  },
  edit: (address, lineId, directionId) =>
    lever.operatorSetLine(
      Number(address),
      lineId === 'none'
        ? null
        : {lineId, ...(directionId ? {directionId} : {})},
    ),
  conflict: (address, stopped) =>
    lever.conflict(Number(address), stopped === 'stopped'),
  train: (address, ...flags) =>
    lever.setDriverView(
      Number(address),
      sampleDriverView(Number(address), {
        auto: flags.includes('auto'),
        controlled: flags.includes('controlled'),
      }),
    ),
  notrain: (address) => lever.setDriverView(Number(address), null),
  central: (state) => {
    lever.centralUnit = state;
  },
  silent: (on) => {
    lever.silent = on !== 'off';
  },
  restart: () => lever.restart(),
  version: (text) => {
    lever.version = text.split('.').map(Number);
  },
  refuse: (code) => {
    lever.refuseWith = code === 'off' ? null : code;
  },
  garbage: () => lever.sendGarbage(),
  lines: (count) =>
    lever.setLines(
      count === 'default' ? DEFAULT_LINES : manyLines(Number(count)),
    ),
  quit: () => {
    lever.stop();
    socket.close();
    process.exit(0);
  },
};

socket.bind(port, host, () => {
  lever.start();
  console.log(
    `Fake Lever on ${host}:${port}, session ${lever.sessionId}, version ${lever.version.join('.')}. Type help.`,
  );
});

readline.createInterface({input: process.stdin}).on('line', (line) => {
  const [name, ...rest] = line.trim().split(/\s+/);
  if (name === '') {
    return;
  }
  const command = commands[name];
  if (command === undefined) {
    console.log(`Unknown command ${name}. Type help.`);
    return;
  }
  try {
    command(...rest);
    console.log('ok');
  } catch (error) {
    console.log(`failed: ${error}`);
  }
});
