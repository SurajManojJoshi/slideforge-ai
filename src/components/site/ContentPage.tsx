import type { ReactNode } from "react";
import { ToolNav } from "@/components/tools/ToolNav";
import { FooterCredit } from "@/components/brand";
import { SiteAds } from "@/components/ads/SiteAds";

/** Shared frame for the plain information pages (About, Contact, Terms, Privacy). */
export function ContentPage({ title, intro, updated, children }: { title: string; intro?: ReactNode; updated?: string; children: ReactNode }) {
  return (
    <div className="sf-site min-h-screen bg-offwhite pb-10">
      <SiteAds />
      <div className="mx-auto w-full max-w-[1180px]">
        <ToolNav />
        <main className="mx-auto max-w-[760px] px-5 pt-6">
          <h1 className="text-[30px] font-black leading-[1.1] tracking-[-0.02em] text-charcoal sm:text-[36px]">{title}</h1>
          {intro && <p className="mt-3 text-[15px] font-semibold leading-relaxed text-[#39463f]">{intro}</p>}
          {updated && <p className="mt-2 text-[11px] font-bold uppercase tracking-[0.1em] text-[#6d7a72]">Last updated {updated}</p>}
          <div className="sf-prose mt-6">{children}</div>
        </main>
        <FooterCredit />
      </div>
    </div>
  );
}
