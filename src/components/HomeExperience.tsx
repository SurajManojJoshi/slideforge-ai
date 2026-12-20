"use client";

import Link from "next/link";
import { CreateDeckForm } from "@/components/CreateDeckForm";
import { AppHeader, Avatar, Label } from "@/components/ui/kit";
import { DeckList } from "@/components/DeckList";
import { FooterCredit } from "@/components/brand";
import { AdSlot } from "@/components/ads/AdSense";
import { ThemeToggle } from "@/components/ThemeToggle";
import type { AdSenseConfig } from "@/lib/adsense";
import { TEMPLATE_CATEGORIES, templateStats } from "@/lib/templates";
import type { CapabilityReport } from "@/lib/types";

type Project = { id: string; title: string; topic: string; slideCount: number; engine: string; qualityScore: number | null; updatedAt: string; themeId: string };

export function HomeExperience({
  projects,
  ads = null,
}: {
  projects: Project[];
  /** Kept for callers; the home page no longer shows capability details. */
  capabilities?: CapabilityReport | null;
  /** Null unless AdSense ids are configured for the home placement; then one labelled unit renders below "Your decks". */
  ads?: AdSenseConfig | null;
}) {
  const stats = templateStats();

  return (
    <div className="sf-site min-h-screen bg-offwhite pb-16">
      <div className="mx-auto w-full max-w-[1180px]">
        <AppHeader
          greeting="AI presentation maker"
          name="SlideForge AI"
          right={
            <>
              <ThemeToggle />
              <Avatar label="SF" badge={projects.length} />
            </>
          }
        />

        {/* The form is the page. The creation animation only appears while a deck is being made or edited. */}
        <div className="mt-4 px-5">
          <div className="mx-auto min-w-0 max-w-[900px] sf-rise">
            <CreateDeckForm />
          </div>
        </div>

        <section className="mt-8 px-5">
          <div className="flex items-end justify-between">
            <div>
              <Label>Recent work</Label>
              <h2 className="sf-subheading mt-1">Your decks</h2>
            </div>
          </div>
          <div className="mt-2">
            <DeckList initial={projects.slice(0, 12)} />
          </div>
        </section>

        {/* Own section, clear of the creation form and its buttons; collapses to nothing when unconfigured, blocked or unfilled. */}
        {ads && (
          <section className="mt-8 px-5" data-testid="ad-section-home">
            <AdSlot config={ads} />
          </section>
        )}

        <section className="mt-8 px-5">
          <div className="sf-nested p-3">
            <div className="flex items-center justify-between">
              <Label>Styles by category</Label>
              <Link href="/templates" className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#8f000e]">All {stats.total} →</Link>
            </div>
            <div className="sf-snap mt-2">
              {TEMPLATE_CATEGORIES.map((item) => (
                <Link
                  key={item.id}
                  href={`/templates?category=${item.id}`}
                  className="w-[188px] rounded-[16px] p-2.5 transition hover:border-charcoal"
                  style={{ border: "1px solid rgba(183,198,194,0.3)", background: "var(--sf-white)" }}
                >
                  <p className="text-[11.5px] font-extrabold leading-tight text-charcoal">{item.label}</p>
                  <p className="mt-0.5 line-clamp-2 text-[9.5px] font-semibold leading-snug text-[#6d7a72]">{item.blurb}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <FooterCredit />
      </div>
    </div>
  );
}
