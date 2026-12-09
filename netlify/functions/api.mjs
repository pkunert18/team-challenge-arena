import { getStore } from "@netlify/blobs";
import { handle } from "../../lib/arena.mjs";

export default async (req) => {
  const store = getStore({ name: "arena", consistency: "strong" });
  try {
    return await handle(req, store);
  } catch (e) {
    return new Response(JSON.stringify({ error: "Server error" }), {
      status: 500,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  }
};

export const config = { path: "/api/*" };
