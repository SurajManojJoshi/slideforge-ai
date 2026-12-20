"use client";

import { useSyncExternalStore } from "react";

/**
 * Tiny browser-preference store (light/dark editor, "tour seen"), persisted in localStorage.
 * useSyncExternalStore keeps server render and hydration consistent (server snapshot = fallback) and updates every
 * component that reads the same key, including other tabs (storage event).
 */
const EVENT = "sf-pref-change";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // private mode / storage disabled: preferences simply don't persist
  }
}

export function setPref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* not persisted; the in-memory event below still updates the UI */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { key, value } }));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function usePref(key: string, fallback: string): string {
  return useSyncExternalStore(
    subscribe,
    () => read(key) ?? fallback,
    () => fallback,
  );
}

/** False during SSR/hydration, true once mounted — for UI that must only appear in the browser (first-visit tour). */
export function useMounted(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}
