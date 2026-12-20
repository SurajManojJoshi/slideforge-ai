/**
 * Whose decks these are. There are no accounts: a visitor of a public site gets a random id in an httpOnly cookie the
 * first time they save something, and every deck, upload, template and brand kit belongs to that id. The owner is ""
 * (one shared workspace) on the computer the app runs on and behind the access password; see sharedWorkspace().
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { brandProfiles, projects, templates } from "@/db/schema";
import { sharedWorkspace } from "@/lib/security/access";
import { siteUrl } from "@/lib/site";

const COOKIE = "sf_visitor";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The owner id of this request. A visitor without a cookie gets an id that owns nothing. */
export async function visitor(): Promise<string> {
  if (sharedWorkspace(await headers(), { password: process.env.SLIDEFORGE_ACCESS_PASSWORD, siteUrl: siteUrl() })) return "";
  const id = (await cookies()).get(COOKIE)?.value;
  return id && UUID.test(id) ? id : randomUUID();
}

/** For requests that save something (route handlers only): also stores the id in the visitor's browser. */
export async function visitorForSave(): Promise<string> {
  const id = await visitor();
  if (id) {
    const secure = (await headers()).get("x-forwarded-proto")?.startsWith("https") ?? false;
    // 400 days is the longest browsers keep a cookie; every save renews it.
    (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 400 * 86_400 });
  }
  return id;
}

const TABLES = { project: projects, template: templates, brand: brandProfiles };
type Owned = keyof typeof TABLES;

export async function owns(kind: Owned, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const table = TABLES[kind] as typeof projects;
  const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.ownerId, await visitor()))).limit(1);
  return Boolean(row);
}

/**
 * The route's params, once the item in the address is known to belong to this visitor; otherwise a 404 that does not
 * say whether it exists. Every handler under an [id] uses this instead of `await params` (scripts/unit/visitor.test.mjs).
 */
export async function ownedParams<T extends { id: string }>(params: Promise<T>, kind: Owned = "project"): Promise<T> {
  const resolved = await params;
  if (!(await owns(kind, resolved.id))) throw Object.assign(new Error(`${kind[0].toUpperCase()}${kind.slice(1)} not found`), { status: 404 });
  return resolved;
}
