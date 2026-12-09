# Team Challenge Arena

Browser team games for workshops: Geo-Challenge (map), Timeline (years) and Estimate & Bet (numbers).

- **One screen:** the host enters aliases, draws two teams, picks captains and plays on a shared screen.
- **Live:** players join on their phones with a room code or QR code. The host screen runs the game.

## How it is built

- `public/index.html` – the whole game (one page).
- `netlify/functions/api.mjs` + `lib/arena.mjs` – a small relay on the same site (`/api/…`). The host writes the game state, phones read it and send their answers. Data lives in Netlify Blobs and rooms expire after 24 hours.
- `test/arena.test.mjs` – checks the relay with an in-memory store: `npm test`.

Deployed by Netlify from this repository (project `team-challenge-arena`). Play at https://team-challenge-arena.netlify.app
