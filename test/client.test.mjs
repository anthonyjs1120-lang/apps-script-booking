import assert from "node:assert/strict";
import { test } from "node:test";
import { newId, post } from "../web/booking.js";

const reply = (body) => ({ fetch: async () => new Response(body) });

test("only an explicit ok counts as sent", async () => {
  assert.equal((await post("x", {}, reply('{"ok":true}'))).ok, true);
  for (const body of ['{"ok":"true"}', "{}", "null", "<html>Sign in</html>", ""]) {
    assert.equal((await post("x", {}, reply(body))).ok, false, body);
  }
  assert.deepEqual(await post("x", {}, reply('{"ok":false,"error":"invalid","field":"email"}')), { ok: false, error: "invalid", field: "email" });
});

test("a request that hangs times out", async () => {
  const hang = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  assert.deepEqual(await post("x", {}, { fetch: hang, timeoutMs: 20 }), { ok: false, error: "network" });
});

test("requests avoid a CORS preflight", async () => {
  let init;
  await post("x", { a: 1 }, { fetch: async (_url, i) => ((init = i), new Response('{"ok":true}')) });
  assert.match(init.headers["Content-Type"], /^text\/plain/);
});

test("ids are accepted by the script", () => assert.match(newId(), /^BK-[0-9A-F]{12}$/));
