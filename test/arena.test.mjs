// Runs the room relay against an in-memory store: node test/arena.test.mjs
import assert from "node:assert/strict";
import { handle } from "../lib/arena.mjs";

function memoryStore() {
  const m = new Map();
  return {
    async get(k, o) { if (!m.has(k)) return null; const v = m.get(k); return o && o.type === "json" ? JSON.parse(v) : v; },
    async set(k, v) { m.set(k, String(v)); },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
    async list(o) { return { blobs: [...m.keys()].filter(k => k.startsWith(o.prefix)).map(key => ({ key })) }; }
  };
}
const store = memoryStore();
const call = async (method, path, body, headers = {}) => {
  const res = await handle(new Request("https://x.test/api/" + path, { method, body, headers }), store);
  return { status: res.status, body: await res.json() };
};

const c = await call("POST", "create");
assert.equal(c.status, 200);
assert.match(c.body.code, /^[A-Z]{5}$/);
const { code, hostKey } = c.body;

assert.equal((await call("GET", "state?room=" + code)).body.phase, "lobby");
assert.equal((await call("GET", "state?room=ZZZZZ")).status, 404);
assert.equal((await call("PUT", "state?room=" + code, JSON.stringify({ v: 1, phase: "guess" }), { "x-host-key": "wrong" })).status, 403);
assert.equal((await call("PUT", "state?room=" + code, JSON.stringify({ v: 1, phase: "guess" }), { "x-host-key": hostKey })).status, 200);
assert.equal((await call("GET", "state?room=" + code)).body.phase, "guess");

assert.equal((await call("POST", "send?room=" + code, JSON.stringify({ t: "join", id: "pabc", name: "Anna" }))).status, 200);
assert.equal((await call("POST", "send?room=" + code, JSON.stringify({ t: "guess", id: "pxyz", round: 0, game: 1, v: 1903, evil: "x".repeat(50) }))).status, 200);
assert.equal((await call("POST", "send?room=" + code, JSON.stringify({ t: "hack", id: "pxyz" }))).status, 400);
assert.equal((await call("POST", "send?room=" + code, JSON.stringify({ t: "join", id: "../x" }))).status, 400);
assert.equal((await call("POST", "send?room=QQQQQ", JSON.stringify({ t: "join", id: "pabc" }))).status, 404);

assert.equal((await call("GET", "inbox?room=" + code)).status, 403);
const inbox = await call("GET", "inbox?room=" + code, undefined, { "x-host-key": hostKey });
assert.equal(inbox.body.msgs.length, 2);
assert.equal(inbox.body.msgs.find(m => m.t === "guess").v, 1903);
assert.equal(inbox.body.msgs.find(m => m.t === "guess").evil, undefined);
assert.equal((await call("GET", "inbox?room=" + code, undefined, { "x-host-key": hostKey })).body.msgs.length, 0);
const timed = await handle(new Request("https://x.test/api/state?room=" + code), store);
assert.ok(Math.abs(Number(timed.headers.get("x-server-now")) - Date.now()) < 5000);
console.log("all relay checks passed");
