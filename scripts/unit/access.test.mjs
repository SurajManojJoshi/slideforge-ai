import test from "node:test";
import assert from "node:assert/strict";
import { decideAccess, parseBasicPassword, constantTimeEqual, isHeavySystemPath } from "../../src/lib/security/access.ts";

const basic = (user, pass) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

test("local mode without password leaves normal routes open", () => {
  assert.equal(decideAccess({ pathname: "/api/projects", authorization: null }, {}).allow, true);
  assert.equal(decideAccess({ pathname: "/", authorization: null }, { NODE_ENV: "production" }).allow, true);
});

test("production without password closes heavy system endpoints unless explicitly enabled", () => {
  for (const pathname of ["/api/system/diagnostics", "/api/system/template-lab", "/api/system/render-lab"]) {
    const closed = decideAccess({ pathname, authorization: null }, { NODE_ENV: "production" });
    assert.equal(closed.allow, false);
    assert.equal(closed.status, 403);
    assert.equal(decideAccess({ pathname, authorization: null }, { NODE_ENV: "production", SLIDEFORGE_ENABLE_SYSTEM_API: "1" }).allow, true);
    assert.equal(decideAccess({ pathname, authorization: null }, { NODE_ENV: "development" }).allow, true);
  }
  assert.equal(decideAccess({ pathname: "/api/system/capabilities", authorization: null }, { NODE_ENV: "production" }).allow, true);
});

test("password mode requires matching Basic credentials", () => {
  const env = { SLIDEFORGE_ACCESS_PASSWORD: "s3cret ✓" };
  const missing = decideAccess({ pathname: "/studio/1", authorization: null }, env);
  assert.deepEqual([missing.allow, missing.status, missing.challenge], [false, 401, true]);
  assert.equal(decideAccess({ pathname: "/studio/1", authorization: basic("anyone", "wrong") }, env).allow, false);
  assert.equal(decideAccess({ pathname: "/studio/1", authorization: "Bearer s3cret" }, env).allow, false);
  assert.equal(decideAccess({ pathname: "/studio/1", authorization: basic("anyone", "s3cret ✓") }, env).allow, true);
  assert.equal(decideAccess({ pathname: "/api/system/diagnostics", authorization: basic("", "s3cret ✓") }, { ...env, NODE_ENV: "production" }).allow, true);
});

test("health probe and ads.txt stay public even in password mode", () => {
  const env = { SLIDEFORGE_ACCESS_PASSWORD: "x" };
  assert.equal(decideAccess({ pathname: "/api/health", authorization: null }, env).allow, true);
  assert.equal(decideAccess({ pathname: "/api/health/", authorization: null }, env).allow, true);
  assert.equal(decideAccess({ pathname: "/ads.txt", authorization: null }, env).allow, true);
  assert.equal(decideAccess({ pathname: "/api/healthz", authorization: null }, env).allow, false);
});

test("password containing a colon and blank passwords are handled", () => {
  assert.equal(parseBasicPassword(basic("u", "a:b:c")), "a:b:c");
  assert.equal(parseBasicPassword("Basic !!!"), null);
  assert.equal(parseBasicPassword(null), null);
  assert.equal(decideAccess({ pathname: "/", authorization: basic("u", "") }, { SLIDEFORGE_ACCESS_PASSWORD: "x" }).allow, false);
  assert.equal(decideAccess({ pathname: "/", authorization: null }, { SLIDEFORGE_ACCESS_PASSWORD: "   " }).allow, true);
});

test("helpers", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abd"), false);
  assert.equal(constantTimeEqual("abc", "abcd"), false);
  assert.equal(isHeavySystemPath("/api/system/diagnostics/extra"), true);
  assert.equal(isHeavySystemPath("/api/system/diagnosticsX"), false);
});
