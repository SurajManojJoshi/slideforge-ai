import type { Metadata } from "next";
import Link from "next/link";
import { ContentPage } from "@/components/site/ContentPage";
import { CREATOR } from "@/components/brand";
import { absoluteUrl } from "@/lib/site";

// Rendered per request so SLIDEFORGE_CONTACT_EMAIL is read at runtime.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Contact SlideForge AI",
    description: "How to reach the maker of SlideForge AI with questions, feedback, bug reports or privacy requests.",
    alternates: { canonical: absoluteUrl("/contact") },
  };
}

/** Optional public contact address (SLIDEFORGE_CONTACT_EMAIL); shown only when it looks like a real address. */
function contactEmail(): string | null {
  const value = process.env.SLIDEFORGE_CONTACT_EMAIL?.trim();
  return value && /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(value) ? value : null;
}

export default function ContactPage() {
  const email = contactEmail();
  return (
    <ContentPage title="Contact" intro={`SlideForge AI is run by ${CREATOR.name}. Questions, feedback, bug reports and privacy requests are all welcome.`}>
      <h2>How to reach us</h2>
      <ul>
        {email && (
          <li>
            <strong>Email:</strong> <a href={`mailto:${email}`}>{email}</a>
          </li>
        )}
        <li>
          <strong>LinkedIn:</strong>{" "}
          <a href={CREATOR.linkedin} target="_blank" rel="noreferrer noopener">
            send a message to {CREATOR.name}
          </a>
        </li>
        <li>
          <strong>GitHub:</strong>{" "}
          <a href={CREATOR.github} target="_blank" rel="noreferrer noopener">
            {CREATOR.github.replace(/^https:\/\//, "")}
          </a>
        </li>
        <li>
          <strong>Portfolio:</strong>{" "}
          <a href={CREATOR.portfolio} target="_blank" rel="noreferrer noopener">
            {CREATOR.portfolio.replace(/^https:\/\/|\/$/g, "")}
          </a>
        </li>
      </ul>

      <h2>Reporting a problem</h2>
      <p>To help us fix it quickly, please tell us:</p>
      <ul>
        <li>what you were doing (for example, the tool you used or the button you pressed),</li>
        <li>what you expected and what happened instead, including any error message,</li>
        <li>your browser and device.</li>
      </ul>
      <p>
        Please do not send confidential documents. If a file causes the problem, describe it or send a version with the sensitive parts
        removed.
      </p>

      <h2>Privacy requests</h2>
      <p>
        To ask about or remove content you created, contact us using one of the options above. You can also delete a presentation yourself from
        the “Your decks” list on the home page. The <Link href="/privacy">privacy policy</Link> explains what is stored and why.
      </p>
    </ContentPage>
  );
}
