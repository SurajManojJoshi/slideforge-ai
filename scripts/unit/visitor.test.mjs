import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sharedWorkspace } from "../../src/lib/security/access.ts";
import { isHeavyRequest } from "../../src/lib/security/rate-limit.ts";

const app = fileURLToPath(new URL("../../src/app/", import.meta.url));
const files = readdirSync(app, { recursive: true }).map((name) => String(name).replace(/\\/g, "/"));

test("every address with a deck, template or brand id checks whose it is", () => {
  const routes = files.filter((name) => /^api\/.*\[id\].*route\.ts$/.test(name));
  assert.ok(routes.length >= 25, `only ${routes.length} routes found`);
  for (const name of routes) {
    const text = readFileSync(app + name, "utf8");
    const handlers = text.match(/export async function (GET|POST|PUT|PATCH|DELETE)/g).length;
    assert.equal(text.match(/await ownedParams\(params/g)?.length ?? 0, handlers, `${name}: ${handlers} handlers, not all use ownedParams`);
    assert.doesNotMatch(text, /await params\b/, name);
    const kind = name.match(/^api\/(\w+?)s\//)[1];
    if (kind !== "project") assert.doesNotMatch(text, new RegExp(`ownedParams\\(params(?!, "${kind}")`), `${name} must check a ${kind}`);
  }
  for (const name of files.filter((file) => /\[id\].*page\.tsx$/.test(file))) assert.match(readFileSync(app + name, "utf8"), /await owns\(/, name);
});

test("only this computer or a password makes one shared workspace; any sign of a public site ends it", () => {
  const shared = (headers, siteUrl = "http://localhost:3000", password) => sharedWorkspace(new Headers(headers), { siteUrl, password });
  assert.equal(shared({ host: "localhost:3000" }), true);
  assert.equal(shared({ host: "127.0.0.1:3000", "x-forwarded-for": "::ffff:127.0.0.1", "x-forwarded-host": "127.0.0.1:3000" }), true);
  assert.equal(shared({ host: "[::1]:3000", "x-forwarded-for": "::1" }), true);
  assert.equal(shared({ host: "slides.example.com" }), false);
  assert.equal(shared({ host: "localhost.example.com" }), false);
  assert.equal(shared({}), false);
  assert.equal(shared({ host: "localhost:3000", "x-forwarded-for": "203.0.113.7" }), false, "a proxy that passes localhost on");
  assert.equal(shared({ host: "localhost:3000", "x-forwarded-for": "127.0.0.1, 203.0.113.7" }), false, "a forged first address");
  assert.equal(shared({ host: "localhost:3000", "x-forwarded-host": "slides.example.com" }), false);
  assert.equal(shared({ host: "localhost:3000" }, "https://slides.example.com"), false, "a public site address");
  assert.equal(shared({ host: "slides.example.com" }, "https://slides.example.com", "secret"), true);
  assert.equal(shared({ host: "slides.example.com" }, "https://slides.example.com", "  "), false);
});

test("heavy requests are counted, reading and typing are not", () => {
  for (const path of ["/api/documents", "/api/tools/summarize", "/api/projects/1/export", "/api/projects/1/images", "/api/templates/1/duplicate"]) assert.equal(isHeavyRequest("POST", path), true, path);
  assert.equal(isHeavyRequest("GET", "/api/assets/search"), true);
  assert.equal(isHeavyRequest("GET", "/api/projects/1/assets"), false);
  assert.equal(isHeavyRequest("PATCH", "/api/projects/1/slides/2"), false);
  assert.equal(isHeavyRequest("POST", "/api/projects/plan"), false, "counted by its own route");
});
