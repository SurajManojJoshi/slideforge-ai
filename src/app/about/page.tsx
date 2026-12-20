import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/site/ContentPage";
import { CREATOR } from "@/components/brand";
import { absoluteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "About SlideForge AI | Who Makes It and How It Works",
    description: "SlideForge AI is a free presentation maker built by Suraj Joshi. Learn how it turns a topic or document into an editable PowerPoint, and how it is funded.",
    alternates: { canonical: absoluteUrl("/about") },
  };
}

export default function AboutPage() {
  return (
    <ContentPage title="About SlideForge AI" intro="SlideForge AI turns a topic, a document or your data into a finished, editable PowerPoint presentation, with a full speech if you want one.">
      <h2>Who runs SlideForge</h2>
      <p>
        SlideForge AI is designed, built and operated by <strong>{CREATOR.name}</strong>, an independent software engineer. You can see more of
        his work on his <a href={CREATOR.portfolio} target="_blank" rel="noreferrer noopener">portfolio</a>, connect on{" "}
        <a href={CREATOR.linkedin} target="_blank" rel="noreferrer noopener">LinkedIn</a> or follow him on{" "}
        <a href={CREATOR.github} target="_blank" rel="noreferrer noopener">GitHub</a>. Questions and feedback are welcome on the{" "}
        <Link href="/contact">contact page</Link>.
      </p>

      <h2>What it does</h2>
      <ul>
        <li>Plans a presentation from your topic and audience: students, teachers, business, investors, technical teams or a general audience.</li>
        <li>Writes the slides, designs them in one of many original styles, and can write a timed speech to go with them.</li>
        <li>Lets you edit any text directly on the slide, present in the browser, and download a native PowerPoint file you can keep editing.</li>
        <li>
          Offers <Link href="/tools">free tools</Link> for related jobs: converting a PDF to slides, redesigning an old deck, writing a presentation
          script, summarising a document, and making diagrams and infographics.
        </li>
      </ul>

      <h2>How it treats facts</h2>
      <p>
        SlideForge does not make up facts or numbers. Figures, charts and quotes come from the files you upload or from cited sources: when you
        allow research, only your topic is sent to Wikipedia, and the article is credited on a sources slide under its CC BY-SA licence. Without
        sources, slides that need numbers show clearly labelled placeholders for you to fill in. Every presentation is checked for layout and
        consistency before you download it.
      </p>

      <h2>How it is funded</h2>
      <p>
        SlideForge is free to use. Public pages such as this one may show advertising from Google AdSense, always labelled “Advertisement” and kept
        apart from the buttons you use. The editor and presenter mode never show ads, and your documents and slides are never shared with
        advertisers. See the <Link href="/privacy">privacy policy</Link> for details.
      </p>
    </ContentPage>
  );
}
