/**
 * Image quality checker + focal point (smart crop) finder, using pixel measurements only.
 *
 * Checks what pixels can prove: the picture decodes, is large enough, has the requested shape (not distorted), is not
 * blank, is neither too dark nor washed out, and is in focus (variance of the Laplacian, calibrated on real generator
 * output: ~200 sharp, <20 visibly blurred). Backgrounds are meant to be soft, so they skip the focus check.
 *
 * What it cannot prove — said plainly in the report: whether the picture shows the right subject (no vision model is
 * used) and whether a generator slipped text into it (no OCR is installed). Those rely on the prompt rules.
 */
import sharp from "sharp";

export type QualityCheck = { id: "decodes" | "size" | "shape" | "blank" | "exposure" | "focus" | "watermark"; label: string; pass: boolean; detail: string; severity: "fail" | "warn" };

export type QualityReport = {
  ok: boolean;
  score: number;
  checks: QualityCheck[];
  width: number;
  height: number;
  focal: { x: number; y: number };
  limits: string;
};

const LIMITS_NOTE = "Relevance to the slide and absence of text cannot be verified automatically (no vision model or OCR); they are enforced through the prompt.";

export const QUALITY_THRESHOLDS = { minShortSide: 400, shapeTolerance: 0.06, minContrast: 10, darkMean: 30, brightMean: 230, minFocus: 30 } as const;

/** Weighted centre of visual interest: local contrast (edges, detail) and colour saturation, with a mild centre prior. */
async function findFocal(bytes: Buffer): Promise<{ x: number; y: number }> {
  const W = 64;
  const H = 36;
  const { data } = await sharp(bytes).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const lum = new Float32Array(W * H);
  const sat = new Float32Array(W * H);
  for (let i = 0; i < W * H; i += 1) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    sat[i] = max === 0 ? 0 : (max - min) / max;
  }
  let meanSat = 0;
  for (const value of sat) meanSat += value;
  meanSat /= sat.length;
  let sum = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 1; y < H - 1; y += 1) {
    for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      const contrast = Math.abs(4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - W] - lum[i + W]);
      const colour = Math.max(0, sat[i] - meanSat) * 255;
      const dx = x / W - 0.5;
      const dy = y / H - 0.5;
      const prior = 1 - 0.6 * Math.min(1, Math.sqrt(dx * dx + dy * dy) * 1.6);
      const weight = (contrast + colour * 0.8) ** 1.5 * prior;
      sum += weight;
      sx += weight * (x + 0.5);
      sy += weight * (y + 0.5);
    }
  }
  if (sum <= 0) return { x: 0.5, y: 0.5 };
  const clamp = (value: number) => Math.min(0.9, Math.max(0.1, value));
  return { x: Number(clamp(sx / sum / W).toFixed(3)), y: Number(clamp(sy / sum / H).toFixed(3)) };
}

export async function assessImage(bytes: Buffer, expected: { width: number; height: number; purpose: "illustration" | "background" | "infographic"; watermark?: boolean }): Promise<QualityReport> {
  const checks: QualityCheck[] = [];
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(bytes).metadata();
    if (!meta.width || !meta.height) throw new Error("no dimensions");
  } catch {
    return {
      ok: false,
      score: 0,
      checks: [{ id: "decodes", label: "Readable image", pass: false, detail: "The file could not be decoded as an image.", severity: "fail" }],
      width: 0,
      height: 0,
      focal: { x: 0.5, y: 0.5 },
      limits: LIMITS_NOTE,
    };
  }
  const width = meta.width;
  const height = meta.height;
  checks.push({ id: "decodes", label: "Readable image", pass: true, detail: `${meta.format?.toUpperCase() ?? "image"} ${width}×${height}`, severity: "fail" });

  const shortSide = Math.min(width, height);
  checks.push({ id: "size", label: "Large enough", pass: shortSide >= QUALITY_THRESHOLDS.minShortSide, detail: shortSide >= QUALITY_THRESHOLDS.minShortSide ? `${width}×${height}` : `Only ${width}×${height}; it would look soft on a projector.`, severity: "fail" });

  const wanted = expected.width / expected.height;
  const actual = width / height;
  const shapeOk = Math.abs(actual / wanted - 1) <= QUALITY_THRESHOLDS.shapeTolerance;
  checks.push({ id: "shape", label: "Not distorted", pass: shapeOk, detail: shapeOk ? "Proportions as requested." : `Proportions ${actual.toFixed(2)} instead of ${wanted.toFixed(2)}; it would be cropped heavily or stretched.`, severity: "fail" });

  const { data, info } = await sharp(bytes).resize({ width: 512 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let total = 0;
  for (const value of data) total += value;
  const mean = total / data.length;
  let variance = 0;
  for (const value of data) variance += (value - mean) ** 2;
  const contrast = Math.sqrt(variance / data.length);
  const minContrast = expected.purpose === "background" ? 4 : QUALITY_THRESHOLDS.minContrast;
  checks.push({ id: "blank", label: "Not blank", pass: contrast >= minContrast, detail: contrast >= minContrast ? `Contrast ${contrast.toFixed(0)}` : "The picture is almost a single flat colour.", severity: "fail" });

  const exposureOk = mean >= QUALITY_THRESHOLDS.darkMean && mean <= QUALITY_THRESHOLDS.brightMean;
  checks.push({ id: "exposure", label: "Well exposed", pass: exposureOk, detail: exposureOk ? `Brightness ${mean.toFixed(0)}/255` : mean < QUALITY_THRESHOLDS.darkMean ? "Too dark to read on a screen." : "Washed out / too bright.", severity: "fail" });

  if (expected.purpose !== "background") {
    const w = info.width;
    const h = info.height;
    let lapSum = 0;
    let lapSq = 0;
    let n = 0;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        const lap = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
        lapSum += lap;
        lapSq += lap * lap;
        n += 1;
      }
    }
    const focus = lapSq / n - (lapSum / n) ** 2;
    checks.push({ id: "focus", label: "In focus", pass: focus >= QUALITY_THRESHOLDS.minFocus, detail: focus >= QUALITY_THRESHOLDS.minFocus ? `Sharpness ${focus.toFixed(0)}` : `Blurry (sharpness ${focus.toFixed(0)}).`, severity: "fail" });
  }

  if (expected.watermark) {
    checks.push({ id: "watermark", label: "No watermark", pass: false, detail: "The free online generator adds a small “pollinations.ai” mark in the bottom-right corner. Add a free token to remove it.", severity: "warn" });
  }

  const failures = checks.filter((check) => !check.pass && check.severity === "fail").length;
  const warnings = checks.filter((check) => !check.pass && check.severity === "warn").length;
  return {
    ok: failures === 0,
    score: Math.max(0, 100 - failures * 30 - warnings * 8),
    checks,
    width,
    height,
    focal: await findFocal(bytes).catch(() => ({ x: 0.5, y: 0.5 })),
    limits: LIMITS_NOTE,
  };
}
