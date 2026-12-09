// Game-room relay for Team Challenge Arena.
// The host screen owns the game: it writes the full state, phones read it.
// Phones drop their answers into a per-player inbox slot that the host collects.
//
// Storage layout (one Netlify Blobs store):
//   rooms/<CODE>/meta        { hostKey, created }
//   rooms/<CODE>/state       latest game state written by the host (JSON text)
//   rooms/<CODE>/up/<id>     latest message from one player (overwritten, read+cleared by the host)

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I / O, easy to read aloud
const MAX_STATE_BYTES = 512 * 1024;
const MAX_MSG_BYTES = 2048;
const ROOM_MAX_AGE_MS = 24 * 3600 * 1000;

// Every response carries the server clock, so all devices agree on round deadlines
const headers = () => ({ "content-type": "application/json", "cache-control": "no-store", "x-server-now": String(Date.now()) });

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });

function randomString(alphabet, len) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}

async function readMeta(store, room) {
  const meta = await store.get(`rooms/${room}/meta`, { type: "json" });
  if (!meta) return null;
  if (Date.now() - (meta.created || 0) > ROOM_MAX_AGE_MS) return null;
  return meta;
}

async function hostAllowed(store, room, req) {
  const meta = await readMeta(store, room);
  if (!meta) return { ok: false, res: json({ error: "Room not found" }, 404) };
  if (req.headers.get("x-host-key") !== meta.hostKey) return { ok: false, res: json({ error: "Not allowed" }, 403) };
  return { ok: true };
}

// Keeps only the fields the game uses, so nobody can stuff the inbox
function cleanMessage(m) {
  const out = {};
  if (typeof m.t === "string" && ["join", "guess", "bet"].includes(m.t)) out.t = m.t; else return null;
  if (typeof m.id === "string" && /^[A-Za-z0-9_]{2,40}$/.test(m.id)) out.id = m.id; else return null;
  if (typeof m.name === "string") out.name = m.name.slice(0, 20);
  for (const k of ["round", "game", "lon", "lat", "v"]) {
    if (typeof m[k] === "number" && Number.isFinite(m[k])) out[k] = m[k];
  }
  if (m.on === "A" || m.on === "B") out.on = m.on;
  out.at = Date.now();
  return out;
}

export async function handle(req, store) {
  const url = new URL(req.url);
  const action = url.pathname.replace(/\/+$/, "").split("/").pop();
  const room = String(url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z]/g, "");

  // Host creates a room
  if (action === "create") {
    if (req.method !== "POST") return json({ error: "Use POST" }, 405);
    for (let i = 0; i < 8; i++) {
      const code = randomString(CODE_LETTERS, 5);
      if (await readMeta(store, code)) continue;
      const hostKey = randomString("abcdefghijklmnopqrstuvwxyz0123456789", 32);
      await store.setJSON(`rooms/${code}/meta`, { hostKey, created: Date.now() });
      await store.set(`rooms/${code}/state`, JSON.stringify({ v: 1, ts: Date.now(), phase: "lobby", players: [] }));
      return json({ code, hostKey });
    }
    return json({ error: "Could not create a room, try again" }, 503);
  }

  if (!/^[A-Z]{5}$/.test(room)) return json({ error: "Invalid room code" }, 400);

  // Game state: phones read it, the host writes it
  if (action === "state") {
    if (req.method === "GET") {
      if (!(await readMeta(store, room))) return json({ error: "Room not found" }, 404);
      const text = await store.get(`rooms/${room}/state`, { type: "text" });
      if (!text) return json({ error: "Room not found" }, 404);
      return new Response(text, { headers: headers() });
    }
    if (req.method === "PUT") {
      const auth = await hostAllowed(store, room, req);
      if (!auth.ok) return auth.res;
      const text = await req.text();
      if (text.length > MAX_STATE_BYTES) return json({ error: "State too large" }, 413);
      try { JSON.parse(text); } catch (e) { return json({ error: "Invalid JSON" }, 400); }
      await store.set(`rooms/${room}/state`, text);
      return json({ ok: true });
    }
    return json({ error: "Use GET or PUT" }, 405);
  }

  // A phone sends an answer / join request
  if (action === "send") {
    if (req.method !== "POST") return json({ error: "Use POST" }, 405);
    const text = await req.text();
    if (text.length > MAX_MSG_BYTES) return json({ error: "Message too large" }, 413);
    let m;
    try { m = cleanMessage(JSON.parse(text)); } catch (e) { m = null; }
    if (!m) return json({ error: "Invalid message" }, 400);
    if (!(await readMeta(store, room))) return json({ error: "Room not found" }, 404);
    await store.setJSON(`rooms/${room}/up/${m.id}`, m);
    return json({ ok: true });
  }

  // The host collects all waiting messages (and clears them)
  if (action === "inbox") {
    if (req.method !== "GET") return json({ error: "Use GET" }, 405);
    const auth = await hostAllowed(store, room, req);
    if (!auth.ok) return auth.res;
    const { blobs } = await store.list({ prefix: `rooms/${room}/up/` });
    const msgs = [];
    await Promise.all(blobs.map(async b => {
      const m = await store.get(b.key, { type: "json" });
      if (m) msgs.push(m);
      await store.delete(b.key);   // a player re-sends until the host confirms, so nothing is lost
    }));
    msgs.sort((a, b) => (a.at || 0) - (b.at || 0));
    return json({ msgs });
  }

  return json({ error: "Not found" }, 404);
}
