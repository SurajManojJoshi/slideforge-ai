import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/site/ContentPage";
import { CREATOR } from "@/components/brand";
import { absoluteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Terms of Use | SlideForge AI",
    description: "The terms for using SlideForge AI and its free presentation tools: your content, acceptable use, accuracy, advertising and liability.",
    alternates: { canonical: absoluteUrl("/terms") },
  };
}

export default function TermsPage() {
  return (
    <ContentPage title="Terms of use" updated="5 December 2026" intro="These terms apply when you use SlideForge AI and its free tools. By using the site, you agree to them.">
      <h2>1. The service</h2>
      <p>
        SlideForge AI (“SlideForge”, “we”) is a free web application, operated by {CREATOR.name}, that creates and edits presentations and offers
        related free tools. We may change, pause or stop any part of the service at any time.
      </p>

      <h2>2. Your content</h2>
      <ul>
        <li>You keep all rights to the topics, files and text you provide, and to the presentations you create.</li>
        <li>
          Only upload material you have the right to use. You are responsible for your content and for how you use the presentations you
          create.
        </li>
        <li>
          <strong>There are no user accounts yet.</strong> Presentations and uploaded documents are stored in a shared workspace, and other
          visitors to this site may be able to see them in the deck list. Do not upload confidential or personal information. You can delete a
          presentation at any time.
        </li>
        <li>
          The summarizer and script writer process your file in memory and do not store it. The infographic tool runs entirely in your browser.
        </li>
      </ul>

      <h2>3. Acceptable use</h2>
      <p>Do not use SlideForge to:</p>
      <ul>
        <li>create or share illegal, hateful, harassing or sexually explicit content, or content that infringes someone else&apos;s rights,</li>
        <li>upload malware, or try to break, overload, scrape or get around the limits of the service,</li>
        <li>mislead people, for example by presenting invented figures as real data.</li>
      </ul>
      <p>We may remove content or block access that breaks these rules.</p>

      <h2>4. Accuracy</h2>
      <p>
        SlideForge builds slides from your topic, your files and cited sources, and does not invent numbers. It can still make mistakes, such as
        misreading a document or shortening a sentence in a way that changes its meaning. Check every presentation before you rely on it or share
        it.
      </p>

      <h2>5. Third-party content and services</h2>
      <ul>
        <li>Research text from Wikipedia is licensed CC BY-SA and is credited on a sources slide. Keep that credit if you reuse the slides.</li>
        <li>Optional AI pictures may come from third-party image services, which have their own terms.</li>
        <li>Public pages may show ads from Google AdSense. Google&apos;s own terms and policies apply to those ads.</li>
      </ul>

      <h2>6. No warranty</h2>
      <p>
        SlideForge is provided free of charge, “as is” and “as available”, without warranties of any kind. We do not guarantee that it will
        always be available or free of errors, or that stored presentations will be kept forever. Keep your own copy of anything important.
      </p>

      <h2>7. Limitation of liability</h2>
      <p>
        As far as the law allows, we are not liable for any indirect or consequential loss, or for loss of data, profits or business, arising
        from your use of SlideForge. Nothing in these terms limits liability that cannot be limited by law.
      </p>

      <h2>8. Changes and contact</h2>
      <p>
        We may update these terms; the date at the top shows the latest version. If you keep using the site after a change, you accept the new
        terms. Questions? See the <Link href="/contact">contact page</Link>. How we handle data is explained in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>
    </ContentPage>
  );
}
