# Backlash P2P Online

Unofficial browser reimplementation of **Backlash (2002)**, with two-player WebRTC multiplayer, room chat and touch controls.

## Run locally

Node.js 22.22–24 and npm are required.

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5206>. The command starts the web client and a local signalling server. No account or Cloudflare login is required. For multiplayer, open the same address in two browser windows, create a room and join with its code. Each player chooses a different machine; the guest readies up and the host starts.

```sh
npm run typecheck
npm run build
```

`dist/` contains the static client. Hosting multiplayer separately also requires the signalling Worker in `worker/`; set `VITE_SIGNAL_URL` at build time and configure its allowed web origins. WebRTC requires a secure context outside localhost. A public STUN server assists discovery; restrictive networks may require a separately configured TURN server.

## Controls

- Player 1: arrow keys or WASD. Player 2 on one keyboard: S/Z/X/C.
- R: restart. Esc: pause. Enter: room chat.
- Mobile: on-screen directional controls.

## Credits and rights

Original game: **© 2002 bamse / Masayuki Shirai**. Browser adaptation and online features: **hangole**.

Original models, images and audio remain the property of their respective rights holders. This is an independent, unofficial version. Source availability does not grant a licence to reuse the original material or the project as a whole. See [resource credits](public/backlash/CREDITS.txt) and [third-party notices](public/THIRD_PARTY_NOTICES.txt).
