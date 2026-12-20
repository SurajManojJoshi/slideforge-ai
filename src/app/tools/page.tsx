import type { Metadata } from "next";
import { ToolCards, ToolNav } from "@/components/tools/ToolNav";
import { FooterCredit } from "@/components/brand";
import { AdSlot } from "@/components/ads/AdSense";
import { SiteAds } from "@/components/ads/SiteAds";
import { getAdSenseConfig } from "@/lib/adsense";
import { TOOLS } from "@/lib/tools/catalog";
import { absoluteUrl, jsonLd } from "@/lib/site";

export const dynamic = "force-dynamic";

const TITLE = "Free AI Presentation Tools: PPT Generator, PDF to PPT and More | SlideForge AI";
const DESCRIPTION =
  "Free AI tools for presentations: generate a PPT from a topic, convert PDF to PPT, redesign old decks, write a speech, summarize slides, and make diagrams, infographics, pitch decks and lessons.";

export async function generateMetadata(): Promise<Metadata> {
  const url = absoluteUrl("/tools");
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: url },
    openGraph: { title: TITLE, description: DESCRIPTION, url, type: "website", siteName: "SlideForge AI" },
  };
}

export default function ToolsIndexPage() {
  const ads = getAdSenseConfig("tools");
  const structured = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Free AI presentation tools",
    itemListElement: TOOLS.map((tool, index) => ({ "@type": "ListItem", position: index + 1, name: tool.name, url: absoluteUrl(`/tools/${tool.slug}`) })),
  };
  return (
    <div className="sf-site min-h-screen bg-offwhite pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <SiteAds />
      <div className="mx-auto w-full max-w-[1180px]">
        <ToolNav />
        <header className="px-5 pt-4">
          <h1 className="text-[30px] font-black leading-[1.08] tracking-[-0.02em] text-charcoal sm:text-[38px]">Free AI presentation tools</h1>
          <p className="mt-2 max-w-[760px] text-[15px] font-semibold leading-relaxed text-[#39463f]">
            Everything you need to make, convert, explain and present slides. Each tool runs right on its page: free, with no sign-up, and every
            presentation downloads as an editable PowerPoint file.
          </p>
        </header>
        <section className="mt-6 px-5" aria-label="Tools">
          <ToolCards />
        </section>
        {ads && (
          <section className="mt-10 px-5" data-testid="ad-section-tools">
            <AdSlot config={ads} />
          </section>
        )}
        <FooterCredit />
      </div>
    </div>
  );
}
