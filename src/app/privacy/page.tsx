import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/site/ContentPage";
import { CREATOR } from "@/components/brand";
import { absoluteUrl } from "@/lib/site";

// Per request, like the other public pages, so the site-wide AdSense settings are read at runtime.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Privacy Policy | SlideForge AI",
    description: "How SlideForge AI handles your files, which cookies and browser storage it uses, and how Google AdSense advertising works on this site.",
    alternates: { canonical: absoluteUrl("/privacy") },
  };
}

export default function PrivacyPage() {
  return (
    <ContentPage title="Privacy & advertising" updated="5 December 2026" intro={`This page explains what SlideForge AI stores, which cookies are used and how advertising works. SlideForge is operated by ${CREATOR.name}.`}>
      <h2>Your content</h2>
      <p>
        Topics, uploaded documents and generated decks are stored in this application&apos;s database so you can edit, regenerate and download
        them. Documents are validated on upload. Optional AI copywriting sends deck text to the configured model provider from the server; no API
        key is ever sent to your browser.
      </p>
      <p>
        <strong>There are no user accounts yet.</strong> Presentations are kept in a shared workspace, so other visitors to this site may be able
        to see them in the deck list. Please do not upload confidential or personal information. You can delete a presentation yourself from the
        “Your decks” list on the home page.
      </p>
      <p>
        The free tools work differently. The summarizer and script writer read your file or text in memory to produce their result and do not
        store it. The diagram tool sends only the text you typed and returns the PowerPoint file without storing anything. The infographic tool
        runs entirely in your browser. Tools that create a presentation (such as the PPT generator, PDF to PPT and the pitch deck and lesson
        generators) save the deck like any other, so you can open it in the editor.
      </p>

      <h2>Research and pictures</h2>
      <p>
        When you allow research, only your topic is sent to Wikipedia. Optional AI pictures send a short picture description, written from the
        slide&apos;s title and topic, to the image service the site is configured to use; your files themselves are never sent.
      </p>

      <h2>Cookies and browser storage</h2>
      <ul>
        <li>
          <strong>SlideForge itself</strong> sets no tracking cookies. It saves a few preferences in your browser&apos;s local storage: light or
          dark mode, the editor&apos;s light or dark theme, whether you have seen the editor tour, and your cookie choice. These never leave your
          browser.
        </li>
        <li>
          <strong>Google AdSense</strong>, when advertising is enabled, may set cookies or use similar technologies to show and measure ads, and
          (with your consent where required) to personalise them.
        </li>
      </ul>
      <p>
        Where the cookie banner is shown, no ad is requested until you choose. “Accept” allows personalised ads; “Only non-personalised ads”
        asks Google not to personalise them. You can change your choice at any time with <strong>Cookie settings</strong> in the footer.
      </p>

      <h2>Advertising</h2>
      <p>
        When advertising is enabled, the public pages (such as the home page, the template library and the free tool pages) and the download page
        may show ads served by Google AdSense, clearly labelled “Advertisement”. On the download page an ad appears only after a presentation has
        been generated and verified, and ads are never required to download your file. The editor and presenter mode never show ads. Your
        documents and slide content are never shared with advertisers.
      </p>
      <p>
        Google and its partners use cookies to serve ads based on your visits to this and other websites. You can manage ad personalisation at{" "}
        <a href="https://adssettings.google.com" target="_blank" rel="noreferrer noopener">
          adssettings.google.com
        </a>{" "}
        and learn how Google uses data at{" "}
        <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noreferrer noopener">
          policies.google.com/technologies/partner-sites
        </a>
        . If you use an ad blocker, everything still works: the ad area simply stays empty.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or requests about your data? Use the <Link href="/contact">contact page</Link>. See also the <Link href="/terms">terms of use</Link>{" "}
        and <Link href="/about">about SlideForge</Link>.
      </p>
    </ContentPage>
  );
}
