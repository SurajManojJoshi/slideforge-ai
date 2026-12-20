/**
 * Offline language support: no network, no model, no dependencies (this file must stay import-free so it can be unit-tested directly).
 *
 * What this provides
 *  - resolveLanguage(): turns what a person types ("Hindi", "हिन्दी", "es", "Deutsch") into a registry entry.
 *  - detectLanguage(): script analysis plus stop-word and marker voting; works on short and long text.
 *  - STOPWORDS: small per-language lists used to keep retrieval and keyword extraction meaningful.
 *  - labels: the fixed scaffolding titles (agenda, sources, Q&A) in each supported language.
 *
 * What it does NOT provide: translation of narrative sentences. The Blueprint engine's own prose stays English;
 * text taken from uploaded sources keeps the language it was written in.
 * Labels were authored without a native-speaker review; treat them as a sensible default, not a final translation.
 */

export type Labels = {
  agendaTitle: string;
  agendaEyebrow: string;
  sourcesTitle: string;
  sourcesEyebrow: string;
  qaTitle: string;
  qaEyebrow: string;
};

export type LanguageInfo = {
  code: string;
  name: string;
  native: string;
  aliases: string[];
  dir: "ltr" | "rtl";
  /** BCP-47 tag used for date formatting. */
  dateLocale: string;
  labels: Labels | null;
};

const L = (agendaTitle: string, agendaEyebrow: string, sourcesTitle: string, sourcesEyebrow: string, qaTitle: string, qaEyebrow: string): Labels => ({
  agendaTitle, agendaEyebrow, sourcesTitle, sourcesEyebrow, qaTitle, qaEyebrow,
});

export const ENGLISH_LABELS: Labels = L("What we will cover", "Agenda", "Sources", "References", "Questions & discussion", "Q&A");

export const LANGUAGES: LanguageInfo[] = [
  { code: "en", name: "English", native: "English", aliases: ["english", "en-us", "en-gb", "en-in"], dir: "ltr", dateLocale: "en-GB", labels: ENGLISH_LABELS },
  { code: "es", name: "Spanish", native: "Español", aliases: ["spanish", "espanol", "español", "castellano", "es-es", "es-mx"], dir: "ltr", dateLocale: "es-ES", labels: L("Qué veremos", "Agenda", "Fuentes y procedencia", "Referencias", "Preguntas y debate", "Preguntas") },
  { code: "fr", name: "French", native: "Français", aliases: ["french", "francais", "français", "fr-fr", "fr-ca"], dir: "ltr", dateLocale: "fr-FR", labels: L("Au programme", "Ordre du jour", "Sources et provenance", "Références", "Questions et discussion", "Questions") },
  { code: "de", name: "German", native: "Deutsch", aliases: ["german", "deutsch", "de-de", "de-at", "de-ch"], dir: "ltr", dateLocale: "de-DE", labels: L("Was wir behandeln", "Agenda", "Quellen und Herkunft", "Quellen", "Fragen und Diskussion", "Fragen") },
  { code: "pt", name: "Portuguese", native: "Português", aliases: ["portuguese", "portugues", "português", "pt-br", "pt-pt"], dir: "ltr", dateLocale: "pt-BR", labels: L("O que vamos abordar", "Agenda", "Fontes e proveniência", "Referências", "Perguntas e discussão", "Perguntas") },
  { code: "it", name: "Italian", native: "Italiano", aliases: ["italian", "italiano", "it-it"], dir: "ltr", dateLocale: "it-IT", labels: L("Di cosa parleremo", "Agenda", "Fonti e provenienza", "Riferimenti", "Domande e discussione", "Domande") },
  { code: "nl", name: "Dutch", native: "Nederlands", aliases: ["dutch", "nederlands", "nl-nl", "nl-be"], dir: "ltr", dateLocale: "nl-NL", labels: L("Wat we behandelen", "Agenda", "Bronnen en herkomst", "Bronnen", "Vragen en discussie", "Vragen") },
  { code: "tr", name: "Turkish", native: "Türkçe", aliases: ["turkish", "turkce", "türkçe", "tr-tr"], dir: "ltr", dateLocale: "tr-TR", labels: L("Neleri ele alacağız", "Gündem", "Kaynaklar ve köken", "Kaynakça", "Sorular ve tartışma", "Soru-Cevap") },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia", aliases: ["indonesian", "bahasa", "bahasa indonesia", "id-id"], dir: "ltr", dateLocale: "id-ID", labels: L("Apa yang akan dibahas", "Agenda", "Sumber dan asal data", "Referensi", "Tanya jawab dan diskusi", "Tanya Jawab") },
  { code: "ru", name: "Russian", native: "Русский", aliases: ["russian", "русский", "ru-ru"], dir: "ltr", dateLocale: "ru-RU", labels: L("О чём мы расскажем", "План", "Источники и происхождение данных", "Источники", "Вопросы и обсуждение", "Вопросы") },
  { code: "uk", name: "Ukrainian", native: "Українська", aliases: ["ukrainian", "українська", "uk-ua"], dir: "ltr", dateLocale: "uk-UA", labels: null },
  { code: "el", name: "Greek", native: "Ελληνικά", aliases: ["greek", "ελληνικά"], dir: "ltr", dateLocale: "el-GR", labels: null },
  { code: "hi", name: "Hindi", native: "हिन्दी", aliases: ["hindi", "हिन्दी", "हिंदी", "hi-in"], dir: "ltr", dateLocale: "hi-IN", labels: L("हम क्या कवर करेंगे", "कार्यसूची", "स्रोत और प्रमाण", "संदर्भ", "प्रश्न और चर्चा", "प्रश्नोत्तर") },
  { code: "mr", name: "Marathi", native: "मराठी", aliases: ["marathi", "मराठी", "mr-in"], dir: "ltr", dateLocale: "mr-IN", labels: L("आपण काय पाहणार आहोत", "कार्यसूची", "स्रोत आणि संदर्भ", "संदर्भ", "प्रश्न आणि चर्चा", "प्रश्नोत्तरे") },
  { code: "bn", name: "Bengali", native: "বাংলা", aliases: ["bengali", "bangla", "বাংলা"], dir: "ltr", dateLocale: "bn-IN", labels: null },
  { code: "ta", name: "Tamil", native: "தமிழ்", aliases: ["tamil", "தமிழ்"], dir: "ltr", dateLocale: "ta-IN", labels: null },
  { code: "te", name: "Telugu", native: "తెలుగు", aliases: ["telugu", "తెలుగు"], dir: "ltr", dateLocale: "te-IN", labels: null },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", aliases: ["gujarati", "ગુજરાતી"], dir: "ltr", dateLocale: "gu-IN", labels: null },
  { code: "ar", name: "Arabic", native: "العربية", aliases: ["arabic", "العربية", "ar-sa", "ar-ae"], dir: "rtl", dateLocale: "ar", labels: L("ما سنتناوله", "جدول الأعمال", "المصادر والمراجع", "المراجع", "الأسئلة والنقاش", "أسئلة وأجوبة") },
  { code: "fa", name: "Persian", native: "فارسی", aliases: ["persian", "farsi", "فارسی"], dir: "rtl", dateLocale: "fa-IR", labels: null },
  { code: "he", name: "Hebrew", native: "עברית", aliases: ["hebrew", "עברית"], dir: "rtl", dateLocale: "he-IL", labels: null },
  { code: "zh", name: "Chinese", native: "中文", aliases: ["chinese", "mandarin", "中文", "简体中文", "汉语", "zh-cn", "zh-hans"], dir: "ltr", dateLocale: "zh-CN", labels: L("内容概览", "议程", "资料来源与出处", "参考资料", "问答与讨论", "问答") },
  { code: "ja", name: "Japanese", native: "日本語", aliases: ["japanese", "日本語", "ja-jp"], dir: "ltr", dateLocale: "ja-JP", labels: L("本日の内容", "アジェンダ", "出典と根拠", "参考文献", "質疑応答とディスカッション", "Q&A") },
  { code: "ko", name: "Korean", native: "한국어", aliases: ["korean", "한국어", "ko-kr"], dir: "ltr", dateLocale: "ko-KR", labels: L("다룰 내용", "안건", "출처 및 근거", "참고 자료", "질의응답 및 토론", "Q&A") },
  { code: "th", name: "Thai", native: "ไทย", aliases: ["thai", "ไทย"], dir: "ltr", dateLocale: "th-TH", labels: null },
];

export function resolveLanguage(input: string | null | undefined): LanguageInfo | null {
  const key = (input ?? "").trim().toLowerCase();
  if (!key) return null;
  return LANGUAGES.find((lang) => lang.code === key || lang.aliases.includes(key) || lang.name.toLowerCase() === key || lang.native.toLowerCase() === key) ?? null;
}

export function languageByCode(code: string): LanguageInfo {
  return LANGUAGES.find((lang) => lang.code === code) ?? LANGUAGES[0];
}

export function labelsFor(code: string): Labels {
  return languageByCode(code).labels ?? ENGLISH_LABELS;
}

/* ------------------------------------------------------------------ stop words ------------------------------------------------------------------ */

const words = (list: string) => new Set(list.split(/\s+/).filter(Boolean));

export const STOPWORDS: Record<string, Set<string>> = {
  es: words("el la los las un una unos unas de del al y o que en es por con para como se su sus lo más pero sus también esta este estos estas son fue ser han hay muy sin sobre entre"),
  fr: words("le la les un une des du de et ou que qui dans est sont pour par avec sur au aux ce cette ces se sa son ses mais plus pas comme aussi être été ont il elle nous vous ils"),
  de: words("der die das den dem des ein eine einer eines und oder aber nicht mit von zu im in ist sind war wird auf für als auch auch sich wie bei nach aus über noch nur wir sie"),
  pt: words("o a os as um uma uns umas de do da dos das e ou que em é por com para como se seu sua seus suas mais mas também são foi ser há muito sem sobre entre"),
  it: words("il lo la i gli le un uno una di del della dei delle e o che in è per con come si suo sua più ma anche sono era essere ha molto senza su tra fra"),
  nl: words("de het een en of dat die in is zijn was voor met van op te aan als ook maar niet naar bij om door over uit nog wij we ze"),
  tr: words("ve bir bu şu o ile için da de ki gibi daha çok en ama veya olarak olan ise mi mı mu mü ne"),
  id: words("dan yang di ke dari untuk dengan pada ini itu adalah akan atau juga tidak dalam sebagai oleh karena lebih saya kami kita mereka"),
  ru: words("и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну для это"),
  uk: words("і в у не що він на я з як а то все вона так його але так ти до же ви за би по тільки її мені було ось від мене ще ні про із"),
  hi: words("का की के में है हैं और से को पर यह वह एक कि भी तो नहीं था थी थे हो कर करने लिए जो इस उस या"),
  mr: words("आहे आहेत आणि व या ती तो ते हा ही हे मध्ये साठी पासून ला चा ची चे च नाही होते होता असे एक"),
  ar: words("في من على إلى عن مع هذا هذه ذلك التي الذي أن إن كان كانت هو هي ما لا أو و ثم كل قد"),
  zh: words("的 了 是 在 和 与 及 也 都 就 而 或 这 那 有 为 以 对 将 被 其 之 并"),
  ja: words("の に は を が と で も し て た する いる ある から まで より こと これ それ"),
  ko: words("이 가 은 는 을 를 에 의 와 과 도 로 으로 에서 그 저 것 수 등"),
  en: words("the and for with that this from into your their about are was were has have not but our you they them its all any more most than then also one two three can will would should could may might must shall which who whom whose what when where why how there here been being does did doing use used using such some other only own same too very just now new get got make made like well even still because while these those"),
};

/* ------------------------------------------------------------------ detection ------------------------------------------------------------------ */

export type Detection = { code: string; confidence: number; script: string };

const SCRIPT_TESTS: { script: string; test: RegExp }[] = [
  { script: "Devanagari", test: /\p{Script=Devanagari}/gu },
  { script: "Arabic", test: /\p{Script=Arabic}/gu },
  { script: "Cyrillic", test: /\p{Script=Cyrillic}/gu },
  { script: "Han", test: /\p{Script=Han}/gu },
  { script: "Kana", test: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu },
  { script: "Hangul", test: /\p{Script=Hangul}/gu },
  { script: "Greek", test: /\p{Script=Greek}/gu },
  { script: "Hebrew", test: /\p{Script=Hebrew}/gu },
  { script: "Thai", test: /\p{Script=Thai}/gu },
  { script: "Bengali", test: /\p{Script=Bengali}/gu },
  { script: "Tamil", test: /\p{Script=Tamil}/gu },
  { script: "Telugu", test: /\p{Script=Telugu}/gu },
  { script: "Gujarati", test: /\p{Script=Gujarati}/gu },
  { script: "Latin", test: /\p{Script=Latin}/gu },
];

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

function vote(tokens: string[], candidates: string[]): { code: string; score: number } {
  let best = { code: candidates[0], score: -1 };
  for (const code of candidates) {
    const list = STOPWORDS[code];
    if (!list) continue;
    let score = 0;
    for (const token of tokens) if (list.has(token)) score += 1;
    if (score > best.score) best = { code, score };
  }
  return best;
}

/** Offline language detection. Returns English with confidence 0 when the text is empty or has no letters. */
export function detectLanguage(text: string): Detection {
  const sample = text.slice(0, 20000);
  const totals = SCRIPT_TESTS.map((entry) => ({ script: entry.script, n: count(sample, entry.test) }));
  const letters = totals.reduce((sum, entry) => sum + entry.n, 0);
  if (!letters) return { code: "en", confidence: 0, script: "Latin" };
  const top = totals.reduce((a, b) => (b.n > a.n ? b : a));
  const share = top.n / letters;
  const tokens = sample.toLowerCase().normalize("NFC").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

  switch (top.script) {
    case "Han": {
      const kana = totals.find((t) => t.script === "Kana")?.n ?? 0;
      return { code: kana > top.n * 0.1 ? "ja" : "zh", confidence: share, script: "Han" };
    }
    case "Kana": return { code: "ja", confidence: share, script: "Kana" };
    case "Hangul": return { code: "ko", confidence: share, script: "Hangul" };
    case "Devanagari": {
      const hi = vote(tokens, ["hi"]).score;
      const mr = vote(tokens, ["mr"]).score;
      return { code: mr > hi ? "mr" : "hi", confidence: share, script: "Devanagari" };
    }
    case "Arabic": return { code: /[پچژگ]/u.test(sample) ? "fa" : "ar", confidence: share, script: "Arabic" };
    case "Cyrillic": return { code: /[іїєґ]/u.test(sample) && !/[ыэъ]/u.test(sample) ? "uk" : "ru", confidence: share, script: "Cyrillic" };
    case "Greek": return { code: "el", confidence: share, script: "Greek" };
    case "Hebrew": return { code: "he", confidence: share, script: "Hebrew" };
    case "Thai": return { code: "th", confidence: share, script: "Thai" };
    case "Bengali": return { code: "bn", confidence: share, script: "Bengali" };
    case "Tamil": return { code: "ta", confidence: share, script: "Tamil" };
    case "Telugu": return { code: "te", confidence: share, script: "Telugu" };
    case "Gujarati": return { code: "gu", confidence: share, script: "Gujarati" };
    default: {
      // Latin script: vote with stop words. Require a clear margin over English before leaving English.
      const latin = ["en", "es", "fr", "de", "pt", "it", "nl", "tr", "id"];
      const scores = latin.map((code) => vote(tokens, [code]));
      scores.sort((a, b) => b.score - a.score);
      const [first, second] = scores;
      if (first.score < 3 || tokens.length === 0) return { code: "en", confidence: 0.3, script: "Latin" };
      const margin = (first.score - second.score) / Math.max(1, first.score);
      return { code: first.code, confidence: Math.min(1, (first.score / tokens.length) * 4) * (0.5 + margin / 2), script: "Latin" };
    }
  }
}

export type DeckLanguage = {
  code: string;
  info: LanguageInfo;
  origin: "requested" | "detected" | "default";
  /** Human-readable explanation to surface in the run log / warnings. */
  note: string | null;
};

/**
 * Chooses the language for the fixed deck scaffolding.
 *  - An explicit non-English request always wins.
 *  - When the request is the English default and "auto" is on, confidently non-English sources decide.
 */
export function resolveDeckLanguage(input: { requested?: string | null; auto?: boolean; sources?: string[] }): DeckLanguage {
  const requested = resolveLanguage(input.requested);
  if (requested && requested.code !== "en") return { code: requested.code, info: requested, origin: "requested", note: null };
  const sample = (input.sources ?? []).join("\n\n").slice(0, 20000);
  if (input.auto !== false && sample.trim()) {
    const found = detectLanguage(sample);
    if (found.code !== "en" && found.confidence >= 0.6) {
      const info = languageByCode(found.code);
      return { code: info.code, info, origin: "detected", note: `Source documents appear to be written in ${info.name}; fixed slide titles follow that language. Choose a language explicitly to override.` };
    }
  }
  const info = requested ?? languageByCode("en");
  return { code: info.code, info, origin: requested ? "requested" : "default", note: null };
}
