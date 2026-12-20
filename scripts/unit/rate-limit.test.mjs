import test from "node:test";
import assert from "node:assert/strict";
import { clientKey, parseLimit, rateLimited, take } from "../../src/lib/security/rate-limit.ts";

test("limits read as count/seconds; 0 or off turns them off; bad values fall back", () => {
  assert.deepEqual(parseLimit("8/600", "1/1"), { max: 8, windowMs: 600_000 });
  assert.equal(parseLimit("0", "8/600"), null);
  assert.equal(parseLimit("off", "8/600"), null);
  assert.deepEqual(parseLimit("lots", "8/600"), { max: 8, windowMs: 600_000 });
  assert.deepEqual(parseLimit(undefined, "40/600"), { max: 40, windowMs: 600_000 });
});

test("a visitor gets the allowed number, then waits; other visitors are not affected; the window slides", () => {
  const limit = { max: 2, windowMs: 1000 };
  assert.equal(take("a", limit, 0).ok, true);
  assert.equal(take("a", limit, 100).ok, true);
  const refused = take("a", limit, 200);
  assert.equal(refused.ok, false);
  assert.equal(refused.retryAfter, 1);
  assert.equal(take("b", limit, 200).ok, true, "another visitor has their own count");
  assert.equal(take("a", limit, 1001).ok, true, "the first request has left the window");
});

test("visitors are told apart by the proxy's forwarded address; the route answers 429 with Retry-After", async () => {
  assert.equal(clientKey(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
  assert.equal(clientKey(new Headers({ "x-real-ip": "198.51.100.2" })), "198.51.100.2");
  assert.equal(clientKey(new Headers()), "local");
  process.env.SLIDEFORGE_RATE_LIMIT_DECKS = "1/600";
  const request = () => new Request("http://x/api/projects/1/generate", { method: "POST", headers: { "x-forwarded-for": "192.0.2.99" } });
  assert.equal(rateLimited(request(), "deck"), null);
  const response = rateLimited(request(), "deck");
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get("Retry-After")) > 0);
  assert.match((await response.json()).error, /Too many presentations/);
  delete process.env.SLIDEFORGE_RATE_LIMIT_DECKS;
});
