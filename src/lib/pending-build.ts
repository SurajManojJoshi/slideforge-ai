"use client";

import type { LayoutId } from "@/lib/types";

/**
 * Hand-off from the creation form to the studio. The form checks the inputs, stores the job here and opens
 * /studio/new at once; the studio then does all the work (upload, plan, research, write, design, check) on screen.
 * Kept in memory on purpose: uploads are File objects, and a job must never run twice. A page reload loses it,
 * and the studio then offers the deck it had already started (its id is kept in sessionStorage).
 */
export type OutlineItem = { key: string; layout: LayoutId; title: string; purpose: string };

/** "auto": the 2–3 pictures that help most (web photos first, AI to fill a gap) · "web": free-licence photos (Openverse) ·
 *  "ai": the free image generator · "mine": the user's own pictures. */
export type PictureSource = "auto" | "none" | "web" | "ai" | "mine";

export type BuildRequest = {
  topic: string;
  audience: string;
  purpose: string;
  tone: string;
  slideTarget: number;
  themeId: string;
  settings: Record<string, unknown> & { research?: boolean; rebuild?: boolean; autoSlideCount?: boolean; audienceStyle?: string };
};

export type BuildJob = {
  /** "create": topic or upload → a new deck. "outline": the user reviewed the slide list on the home page; only writing is left. */
  kind: "create" | "outline";
  /** What the studio shows in "Your request". `pictures`: where pictures for the slides that need one come from. */
  summary: { topic: string; audienceLabel: string; styleName: string; length: string; research: boolean; files: string[]; rebuild: boolean; pictures: PictureSource };
  request: BuildRequest;
  /** Reference documents (uploaded and used as sources). */
  files: File[];
  /** The user's own pictures (pictures: "mine"), placed in order on the slides that need one. */
  pictures: File[];
  /** No title typed for an upload: the deck takes the title found inside the file. */
  titleFromFiles: boolean;
  /** Custom template to apply after writing ("" = the built-in style). */
  customId: string;
  /** Where the editor opens: "script" lands with the full speech open (script writer tool). */
  after: "editor" | "script";
  /** Set for kind "outline". */
  projectId?: string;
  outline?: OutlineItem[];
  /** Set once the studio has started it (React may mount the page twice in development). */
  started?: boolean;
};

export const LAST_BUILD_KEY = "sf-last-build";

let pending: BuildJob | null = null;

export function setPendingBuild(job: BuildJob) {
  pending = job;
}

/** The job waiting for the studio, if it has not been started yet. */
export function peekPendingBuild(): BuildJob | null {
  return pending && !pending.started ? pending : null;
}

/** Marks the job as started. False if it already was (a second mount, or the page opened again with Back). */
export function claimBuild(job: BuildJob): boolean {
  if (job.started) return false;
  job.started = true;
  return true;
}

/** Remembers the deck being made, so a reload of /studio/new can still offer it. */
export function rememberBuild(projectId: string) {
  try {
    window.sessionStorage.setItem(LAST_BUILD_KEY, projectId);
  } catch {
    /* storage off: a reload simply cannot offer the deck */
  }
}

export function lastBuild(): string | null {
  try {
    return window.sessionStorage.getItem(LAST_BUILD_KEY);
  } catch {
    return null;
  }
}
