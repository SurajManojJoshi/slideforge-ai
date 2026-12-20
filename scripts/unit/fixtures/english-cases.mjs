export const mk = (filename, text, series = []) => ({ filename, content: text, numericSeries: series, pageCount: 2, chunks: text.split(/\n\n/).map((t, i) => ({ id: `c${i}`, text: t, locator: `${filename} · p.${i + 1}`, tokens: t.length })) });
export const english = "Revenue grew 12% in the third quarter, driven by enterprise renewals and a stronger pipeline. Churn fell to 3.1% after the onboarding redesign shipped in July.\n\nThe cloud migration will reduce infrastructure cost by an estimated 18% over two years. Security reviews remain the largest delivery risk for the platform team.\n\nA microservice architecture is defined as a collection of loosely coupled services. Latency targets were set at 200 ms for the checkout flow.";
const cases = [
  { topic: "Cloud migration strategy for a mid-size bank", audience: "Executive leadership team", purpose: "Secure investment", tone: "professional", slideTarget: 10, documents: [] },
  { topic: "Introduction to photosynthesis for high school", audience: "Students", purpose: "Teach the topic clearly", tone: "friendly", slideTarget: 6, documents: [] },
  { topic: "Product roadmap for the mobile app", audience: "Technical team", purpose: "Inform and align a decision", tone: "professional", slideTarget: 14, documents: [] },
  { topic: "Cloud migration revenue and churn review", audience: "Investors", purpose: "Secure investment", tone: "professional", slideTarget: 9, documents: [mk("q3-review.docx", english)] },
  { topic: "Research methods overview", audience: "Academic reviewers", purpose: "Inform", tone: "formal", slideTarget: 8, documents: [mk("a.txt", english), mk("b.txt", english.replace("12%", "15%"))], language: "English", autoLanguage: true },
];
export { cases };
