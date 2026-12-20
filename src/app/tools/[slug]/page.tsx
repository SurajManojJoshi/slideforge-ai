import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ToolWidget } from "@/components/tools/ToolWidget";
import { ToolCards, ToolNav } from "@/components/tools/ToolNav";
import { FooterCredit } from "@/components/brand";
import { AdSlot } from "@/components/ads/AdSense";
import { SiteAds } from "@/components/ads/SiteAds";
import { getAdSenseConfig } from "@/lib/adsense";
import { getTool } from "@/lib/tools/catalog";
import { absoluteUrl, jsonLd } from "@/lib/site";

// Rendered per request: the ad unit and the canonical base URL are read from the environment at runtime.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) return { title: "Tool not found | SlideForge AI" };
  const url = absoluteUrl(`/tools/${tool.slug}`);
  return {
    title: tool.metaTitle,
    description: tool.metaDescription,
    keywords: tool.keywords,
    alternates: { canonical: url },
    openGraph: { title: tool.metaTitle, description: tool.metaDescription, url, type: "website", siteName: "SlideForge AI" },
    twitter: { card: "summary", title: tool.metaTitle, description: tool.metaDescription },
  };
}

export default async function ToolPage({ params }: Params) {
  const { slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  const ads = getAdSenseConfig("tools");
  const url = absoluteUrl(`/tools/${tool.slug}`);
  const structured = [
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: tool.name,
      url,
      description: tool.metaDescription,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any (web browser)",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: tool.faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "SlideForge AI", item: absoluteUrl("/") },
        { "@type": "ListItem", position: 2, name: "Free tools", item: absoluteUrl("/tools") },
        { "@type": "ListItem", position: 3, name: tool.name, item: url },
      ],
    },
  ];

  return (
    <div className="sf-site min-h-screen bg-offwhite pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <SiteAds />
      <div className="mx-auto w-full max-w-[1180px]">
        <ToolNav />

        <header className="px-5 pt-4">
          <nav aria-label="Breadcrumb" className="text-[11.5px] font-bold text-[#6d7a72]">
            <Link href="/" className="hover:text-[#ca0013]">Home</Link> <span aria-hidden>›</span>{" "}
            <Link href="/tools" className="hover:text-[#ca0013]">Free tools</Link> <span aria-hidden>›</span> <span className="text-charcoal">{tool.name}</span>
          </nav>
          <div className="mt-3 flex items-start gap-3">
            <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px] text-[24px]" style={{ background: "rgba(202,0,19,0.08)" }}>
              {tool.icon}
            </span>
            <div className="min-w-0">
              <h1 className="text-[30px] font-black leading-[1.08] tracking-[-0.02em] text-charcoal sm:text-[38px]">{tool.h1}</h1>
              <p className="mt-2 max-w-[760px] text-[15px] font-semibold leading-relaxed text-[#39463f]">{tool.intro}</p>
              <p className="mt-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-[#8f000e]">Free · no sign-up · for {tool.audience.toLowerCase()}</p>
            </div>
          </div>
        </header>

        <div className="mt-5 px-5 sf-rise">
          <ToolWidget slug={tool.slug} />
        </div>

        <section className="mt-10 px-5" aria-labelledby="how-heading">
          <h2 id="how-heading" className="sf-subheading">How to use the {tool.name}</h2>
          <ol className="mt-3 grid gap-2.5 md:grid-cols-3">
            {tool.steps.map(([title, body], index) => (
              <li key={title} className="rounded-[18px] bg-white p-4" style={{ border: "1px solid rgba(183,198,194,0.45)" }}>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-charcoal text-[12px] font-black text-white">{index + 1}</span>
                <h3 className="mt-2 text-[15px] font-extrabold text-charcoal">{title}</h3>
                <p className="mt-1 text-[13px] font-semibold leading-snug text-[#5c6a63]">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-10 px-5" aria-labelledby="features-heading">
          <h2 id="features-heading" className="sf-subheading">What you get</h2>
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {tool.features.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-[13.5px] font-semibold leading-snug text-[#26302a]">
                <span aria-hidden className="mt-0.5 text-[#1d7a45]">✓</span>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Own section, well below the tool's buttons; renders nothing unless AdSense ids are configured. */}
        {ads && (
          <section className="mt-10 px-5" data-testid="ad-section-tools">
            <AdSlot config={ads} />
          </section>
        )}

        <section className="mt-10 px-5" aria-labelledby="faq-heading">
          <h2 id="faq-heading" className="sf-subheading">Frequently asked questions</h2>
          <div className="mt-3 space-y-2">
            {tool.faq.map((item) => (
              <details key={item.q} className="rounded-[16px] bg-white p-3.5" style={{ border: "1px solid rgba(183,198,194,0.45)" }}>
                <summary className="cursor-pointer text-[14px] font-extrabold text-charcoal">{item.q}</summary>
                <p className="mt-1.5 text-[13.5px] font-semibold leading-relaxed text-[#39463f]">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mt-10 px-5" aria-labelledby="related-heading">
          <div className="flex items-end justify-between gap-2">
            <h2 id="related-heading" className="sf-subheading">More free tools</h2>
            <Link href="/tools" className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-[#8f000e]">All tools →</Link>
          </div>
          <div className="mt-3">
            <ToolCards slugs={tool.related} current={tool.slug} />
          </div>
        </section>

        <FooterCredit />
      </div>
    </div>
  );
}
