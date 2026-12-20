import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SITE_THEME_BOOT } from "@/lib/site-theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "SlideForge AI — Intelligent Presentation Engineering Studio",
  description:
    "Turn a topic, documents or data into a structured, on-brand deck, validate the layout, then export a native, editable PowerPoint file.",
  authors: [
    { name: "Suraj Joshi", url: "https://suraj28.netlify.app/" },
    { name: "Suraj Joshi on LinkedIn", url: "https://www.linkedin.com/in/suraj-joshi-0a914a281" },
  ],
  creator: "Suraj Joshi",
  keywords: ["AI presentation", "PPTX export", "presentation design system", "outline approval"],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // data-theme is set by the boot script before React hydrates, so the attribute may differ from the server HTML.
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#eeebe3" />
        <script dangerouslySetInnerHTML={{ __html: SITE_THEME_BOOT }} />
      </head>
      <body className="min-h-screen bg-offwhite text-charcoal antialiased">{children}</body>
    </html>
  );
}
