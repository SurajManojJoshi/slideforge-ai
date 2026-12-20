"use client";

import { useEffect } from "react";
import { setPref, usePref } from "@/lib/ui-prefs";
import { SITE_THEME_KEY } from "@/lib/site-theme";

function apply(theme: string) {
  const root = document.documentElement;
  if (theme === "dark") root.dataset.theme = "dark";
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101512" : "#eeebe3");
}

/** Light / dark switch for the public pages (home, tools, templates, privacy, download). */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = usePref(SITE_THEME_KEY, "light");
  useEffect(() => apply(theme), [theme]);
  return (
    <div role="group" aria-label="Colour mode" className={`sf-theme-toggle inline-flex shrink-0 items-center rounded-full p-[3px] ${className}`}>
      {(["light", "dark"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={theme === mode}
          title={mode === "light" ? "Light (white) mode" : "Dark mode"}
          onClick={() => setPref(SITE_THEME_KEY, mode)}
          className="sf-theme-option rounded-full px-2.5 py-[6px] text-[11px] font-extrabold leading-none transition"
        >
          <span aria-hidden>{mode === "light" ? "☀" : "☾"}</span>
          <span className="ml-1 hidden sm:inline">{mode === "light" ? "Light" : "Dark"}</span>
          <span className="sr-only sm:hidden">{mode === "light" ? "Light mode" : "Dark mode"}</span>
        </button>
      ))}
    </div>
  );
}
