// Start with: node server.js        (or: PORT=8080 node server.js)

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Lobby } from './server/lobby.js';
import { staticFiles } from './server/static.js';

const PORT = Number(process.env.PORT) || 3000;
const here = path.dirname(fileURLToPath(import.meta.url));

/** Addresses other devices can use, most likely home/office Wi-Fi first. */
function lanUrls() {
  const virtual = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|tailscale|zerotier|^br-|^veth|^utun/i;
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).map((n) => ({ ...n, name })))
    .filter((n) => (n.family === 'IPv4' || n.family === 4) && !n.internal && !n.address.startsWith('169.254.'))
    .sort((a, b) => score(a) - score(b))
    .map((n) => `http://${n.address}:${PORT}`);
  function score(n) {
    return (virtual.test(n.name) ? 10 : 0) + (n.address.startsWith('192.168.') ? 0 : n.address.startsWith('10.') ? 1 : 2);
  }
}

const files = staticFiles([
  ['/shared/', path.join(here, 'shared')],
  ['/', path.join(here, 'public')],
]);

const server = http.createServer((req, res) => {
  if (req.url === '/lan.json') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ urls: lanUrls() }));
  }
  files(req, res);
});

const lobby = new Lobby();
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096, perMessageDeflate: { threshold: 2048 } });
wss.on('connection', (socket) => lobby.connect(socket));
wss.on('error', () => {}); // reported by the HTTP server below

// Notice phones that vanished without saying goodbye.
setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.isAlive) socket.terminate();
    else {
      socket.isAlive = false;
      socket.ping();
    }
  }
}, 10_000).unref();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is already in use. Is the game already running?\nTo use another port:  PORT=3001 node server.js   (Windows: set PORT=3001 && node server.js)\n`);
  else console.error(err.message);
  process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
  const urls = lanUrls();
  console.log('\n  Marbles (ብይ) is running.\n');
  console.log(`  On this computer:       http://localhost:${PORT}`);
  if (urls.length) urls.forEach((u, i) => console.log(`  ${i ? '                or:' : 'On the same Wi-Fi: '}     ${u}`));
  else console.log('  No Wi-Fi address found. Connect to the network and restart.');
  console.log('\n  Keep this window open while you play. Press Ctrl+C to stop.\n');
});
