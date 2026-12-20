import Link from "next/link";
import type { ReactNode } from "react";
import { CookieSettingsLink } from "@/components/ads/AdSense";

export const CREATOR = {
  name: "Suraj Joshi",
  initials: "SJ",
  role: "Creator & engineer · SlideForge AI",
  portfolio: "https://suraj28.netlify.app/",
  linkedin: "https://www.linkedin.com/in/suraj-joshi-0a914a281",
  github: "https://github.com/SurajManojJoshi",
};

const PortfolioIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
  </svg>
);

const LinkedInIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM2.5 9h5v12.5h-5V9Zm7.5 0h4.8v1.7h.07a5.26 5.26 0 0 1 4.73-2.6c5.06 0 6 3.33 6 7.66v5.74h-5V16c0-1.36-.02-3.1-1.9-3.1-1.9 0-2.2 1.48-2.2 3v5.6h-5V9Z" />
  </svg>
);

const GitHubIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.55v-2.1c-3.2.7-3.88-1.38-3.88-1.38-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.84 1.18 3.1 0 4.43-2.69 5.4-5.25 5.69.41.35.78 1.05.78 2.12v3.14c0 .3.2.66.8.55A11.5 11.5 0 0 0 23.5 12A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

const footerLink = "rounded-full px-2.5 py-1.5 text-[13px] font-bold text-[#5c6a63] transition hover:text-[#ca0013]";
const socialButton = "sf-credit-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-extrabold transition hover:-translate-y-0.5";

/**
 * Site footer: "Built by" with the creator's links on the left, and the pages Google AdSense expects every site to
 * have (About, Contact, Terms, Privacy) on the right. Stacks and centres on phones.
 */
export function FooterCredit({ children }: { children?: ReactNode }) {
  return (
    <footer className="mt-10 px-5 pb-6">
      <div className="sf-divider" />
      <div className="flex flex-col items-center gap-5 pt-6 lg:flex-row lg:justify-between">
        {/* The credit is a full, readable card: a large avatar, the name in big type, and labelled buttons. */}
        <div className="sf-credit flex w-full max-w-[820px] flex-col items-center gap-4 rounded-[24px] px-5 py-4 text-center sm:flex-row sm:text-left lg:w-auto">
          <span
            className="grid h-14 w-14 shrink-0 place-items-center rounded-full text-[17px] font-black text-white"
            style={{ background: "linear-gradient(135deg, #ca0013, #7d000c)", boxShadow: "0 10px 22px -8px rgba(202,0,19,0.7)" }}
            aria-hidden
          >
            {CREATOR.initials}
          </span>
          <div className="leading-tight">
            <p className="sf-credit-sub text-[11px] font-extrabold uppercase tracking-[0.14em]">Built by</p>
            <p className="sf-credit-name mt-1 text-[20px] font-black">
              <a href={CREATOR.portfolio} target="_blank" rel="noreferrer noopener" className="transition hover:text-[#ca0013]">
                {CREATOR.name}
              </a>
            </p>
            <p className="sf-credit-sub mt-1 text-[12.5px] font-semibold sm:whitespace-nowrap">
              {CREATOR.role} · © {new Date().getFullYear()}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 sm:ml-2 sm:flex-nowrap sm:justify-start">
            <a href={CREATOR.portfolio} target="_blank" rel="noreferrer noopener" className={socialButton} aria-label={`${CREATOR.name} — portfolio`} title="Portfolio">
              <PortfolioIcon /> Portfolio
            </a>
            <a href={CREATOR.linkedin} target="_blank" rel="noreferrer noopener" className={socialButton} aria-label={`${CREATOR.name} on LinkedIn`} title="LinkedIn">
              <LinkedInIcon /> LinkedIn
            </a>
            <a href={CREATOR.github} target="_blank" rel="noreferrer noopener" className={socialButton} aria-label={`${CREATOR.name} on GitHub`} title="GitHub">
              <GitHubIcon /> GitHub
            </a>
          </div>
        </div>
        <nav aria-label="Site" className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1">
          <Link href="/about" className={footerLink}>
            About
          </Link>
          <Link href="/contact" className={footerLink}>
            Contact
          </Link>
          <Link href="/terms" className={footerLink}>
            Terms
          </Link>
          <Link href="/privacy" className={footerLink}>
            Privacy
          </Link>
          <CookieSettingsLink className={footerLink} />
          {children}
        </nav>
      </div>
    </footer>
  );
}
/** Compact Portfolio + LinkedIn pair for headers and side panels. `tone="dark"` for the studio's dark chrome. */
export function CreatorLinks({ tone = "light" }: { tone?: "light" | "dark" }) {
  const base =
    tone === "dark"
      ? { background: "rgba(255,255,255,0.06)", border: "1px solid rgba(183,198,194,0.3)", color: "#dfe5e0" }
      : { background: "var(--sf-white)", border: "1px solid rgba(183,198,194,0.45)", color: "var(--sf-charcoal)" };
  const cls = "inline-flex items-center gap-1.5 rounded-full px-3 py-[7px] text-[10.5px] font-extrabold transition hover:opacity-80";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <a href={CREATOR.portfolio} target="_blank" rel="noreferrer noopener" className={cls} style={base} title={`${CREATOR.name} — portfolio`}>
        <PortfolioIcon /> Portfolio
      </a>
      <a
        href={CREATOR.linkedin}
        target="_blank"
        rel="noreferrer noopener"
        className={cls}
        style={{ background: "#0a66c2", border: "1px solid #0a66c2", color: "var(--sf-white)" }}
        title={`${CREATOR.name} on LinkedIn`}
      >
        <LinkedInIcon /> LinkedIn
      </a>
    </div>
  );
}
