import Link from "next/link";
import { TOOLS } from "@/lib/tools/catalog";
import { ThemeToggle } from "@/components/ThemeToggle";

/** Brand + navigation for the public tool pages. Not an <h1>: each tool page has its own keyword heading. */
export function ToolNav() {
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-8" aria-label="Main">
      <Link href="/" className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-[#ca0013] text-[13px] font-black text-white">SF</span>
        <span className="text-[17px] font-black tracking-[-0.01em] text-charcoal">SlideForge AI</span>
      </Link>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ThemeToggle />
        <Link href="/tools" className="sf-btn sf-btn-secondary" style={{ padding: "9px 14px", fontSize: 11.5 }}>
          Free tools
        </Link>
        {/* Wrapped: .sf-btn sets display itself, which would override a "hidden" class on the link. */}
        <span className="hidden sm:inline-flex">
          <Link href="/templates" className="sf-btn sf-btn-secondary" style={{ padding: "9px 14px", fontSize: 11.5 }}>
            Templates
          </Link>
        </span>
        <Link href="/" className="sf-btn sf-btn-primary" style={{ padding: "9px 14px", fontSize: 11.5 }}>
          Make a deck
        </Link>
      </div>
    </nav>
  );
}

/** Grid of tool cards (tools index, related tools, home page). */
export function ToolCards({ slugs, current }: { slugs?: string[]; current?: string }) {
  const list = (slugs ? slugs.map((slug) => TOOLS.find((tool) => tool.slug === slug)).filter((tool) => tool !== undefined) : TOOLS).filter((tool) => tool.slug !== current);
  return (
    <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((tool) => (
        <li key={tool.slug}>
          <Link href={`/tools/${tool.slug}`} className="flex h-full items-start gap-3 rounded-[18px] bg-white p-3.5 transition hover:border-charcoal" style={{ border: "1px solid rgba(183,198,194,0.45)" }}>
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] text-[19px]" style={{ background: "rgba(202,0,19,0.07)" }}>
              {tool.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] font-extrabold leading-tight text-charcoal">{tool.name}</span>
              <span className="mt-0.5 block text-[12px] font-semibold leading-snug text-[#5c6a63]">{tool.tagline}</span>
              <span className="mt-1 block text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#8f000e]">For {tool.audience.toLowerCase()}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
