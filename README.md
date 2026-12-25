# Marbles (ብይ)

A 2 to 5 player marble game for browsers on the same Wi-Fi.

## Start a game

1. Install [Node.js](https://nodejs.org) 18 or newer on the computer that will host. Only this computer needs it.
2. Windows: double-click `start.bat`. Mac or Linux: run `./start.sh`. Or run `node server.js` in this folder. Everything it needs is included, so there is no install step and no internet needed.
3. Open `http://localhost:3000`, choose **Create game**, and enter the lobby.
4. Other players scan the QR code in the lobby, or open the address shown there and enter the room code.
5. When at least two players are in, press **Start game**.

**Others can't connect?** Allow Node.js through the firewall when Windows asks (tick *Private networks*). Check that everyone is on the same Wi-Fi, and not on a guest network, which often blocks devices from seeing each other.

To use another port: `PORT=8080 node server.js` (Windows: `set PORT=8080 && node server.js`).

## Where things are

| Path | What it does |
| --- | --- |
| `server.js` | Starts the web server and the WebSocket |
| `server/lobby.js` | Room codes, and messages from players |
| `server/room.js` | One room: host, players, turn clock, reconnecting |
| `server/game.js` | The rules, with no networking or graphics in it |
| `server/physics.js` | Rapier world. Simulates each shot and records it |
| `shared/constants.js` | Sizes, shot power, marble colours |
| `shared/terrain.js` | Ground, mud and rocks, generated from one seed |
| `public/js/main.js` | Connects server messages to the screen |
| `public/js/world.js` | Three.js scene and shot playback |
| `public/js/camera.js`, `controls.js` | Cameras, aiming, touch and keyboard |
| `public/js/ui.js` | Screens, HUD and messages |
| `tests/` | Rule and physics tests: `npm test` |

Physics runs only on the server. It works out a whole shot, then sends every browser the same recording to play. All players see the same result, and nobody can change it from their own device.

## Common changes

- Harder or easier hole: `HOLE` in `shared/constants.js`
- Shot strength: `SHOT.maxSpeed` in `shared/constants.js`
- How far marbles roll: `FIRM_DRAG` and `MUD_DRAG` in `server/physics.js`
- Turn time limit: `TURN_SECONDS` in `server/room.js`
- Number of rocks: `buildRocks` in `shared/terrain.js`

## Going online later

The server already handles many rooms at once, and the browser switches to secure WebSockets on `https`. Run it on any host that supports Node.js and WebSockets, and set `PORT` if the host needs it. Static hosting such as GitHub Pages is not enough, because the server runs the game. Before opening it to the public, add rate limiting and, if you want them, accounts.

## Licences

Three.js (MIT), Rapier (Apache 2.0), ws (MIT), qrcode-generator (MIT), Bricolage Grotesque and Noto Serif Ethiopic (SIL Open Font License).
