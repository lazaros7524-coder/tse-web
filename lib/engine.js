/* ============================================================
   TSE Engine — Step 3 (Prompt Builder) + Step 5 (Simplification Rules)
   + Step 4 (Image Analyzer — parsing side only; the actual vision call
   happens server-side in pages/api/analyze-image.js)
   پورت‌شده از نسخه‌ی Node.js پروژه، بدون تغییر منطقی.
   ============================================================ */
import { DATA } from "./data";

/* ---------------- Step 5: Simplification Rules (پورت مستقیم) ---------------- */

const SIZE_SCORE = { XS: 1, S: 3, M: 5, L: 8, XL: 10 };
const VALID_SIZES = Object.keys(SIZE_SCORE);

const SUBJECT_BASELINE_ADJUSTMENT = {
  vol_01: { delta: 1.0, reason: "پرتره برای حفظ شباهت معمولاً به جزئیات بیشتری نیاز دارد." },
  vol_02: { delta: 0.5, reason: "حیوانات برای حفظ گونه/بافت پوست-پر معمولاً کمی جزئیات بیشتر می‌خواهند." },
  vol_05: { delta: 0.5, reason: "آناتومی/جمجمه برای خوانایی ساختار استخوانی به جزئیات بیشتری نیاز دارد." },
  vol_06: { delta: 0.5, reason: "طرح‌های مکانیکی معمولاً دارای اجزای ریز متعدد هستند." },
  vol_03: { delta: 0, reason: null },
  vol_04: { delta: 0, reason: null },
  vol_07: { delta: -0.5, reason: "کاورآپ اغلب باید ساده‌تر و متراکم‌تر طراحی شود تا روی طرح قبلی را کاملاً بپوشاند." },
};

const BODY_PLACEMENT_CAPS = {
  finger: { cap: 3, reason: "انگشت: پوست نازک و سایش بالا — ریسک بلوآوت و محو شدن جزئیات ریز بالاست." },
  hand: { cap: 4, reason: "کف/پشت دست: تجدید سلولی سریع و سایش بالا." },
  behind_ear: { cap: 3, reason: "پشت گوش: فضای بسیار کوچک و پوست نازک." },
  elbow: { cap: 4, reason: "آرنج: کشیدگی و سایش زیاد پوست." },
  foot: { cap: 4, reason: "کف/روی پا: سایش بالا از کفش و راه رفتن." },
  neck: { cap: 5, reason: "گردن: پوست نسبتاً نازک و در معرض دید مداوم." },
  rib: { cap: 6, reason: "دنده: پوست روی استخوان کشیده می‌شود و با تنفس حرکت می‌کند." },
};

const BODY_PLACEMENTS = [
  { id: "finger", fa: "انگشت" }, { id: "hand", fa: "دست" }, { id: "behind_ear", fa: "پشت گوش" },
  { id: "elbow", fa: "آرنج" }, { id: "foot", fa: "پا" }, { id: "neck", fa: "گردن" },
  { id: "rib", fa: "دنده" }, { id: "back", fa: "کمر/پشت" }, { id: "thigh", fa: "ران" },
  { id: "chest", fa: "قفسه سینه" }, { id: "forearm", fa: "ساعد" }, { id: "calf", fa: "ساق پا" },
  { id: "shoulder", fa: "شانه" }, { id: "upper_arm", fa: "بازو" },
];

function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

function computeScore({ size = "M", imageComplexity = null, subjectId = null, bodyPlacement = null, identityPreservation = "standard" } = {}) {
  const resolvedSize = VALID_SIZES.includes(size) ? size : "M";
  const sizeScore = SIZE_SCORE[resolvedSize];
  let rawScore; let usedImageComplexity = false;
  if (typeof imageComplexity === "number" && imageComplexity >= 1 && imageComplexity <= 10) {
    rawScore = sizeScore * 0.55 + imageComplexity * 0.45;
    usedImageComplexity = true;
  } else { rawScore = sizeScore; }
  const subjectAdj = (subjectId && SUBJECT_BASELINE_ADJUSTMENT[subjectId]) || { delta: 0, reason: null };
  rawScore += subjectAdj.delta;
  let identityAdj = 0;
  if (identityPreservation === "high") identityAdj = 1;
  rawScore += identityAdj;
  let score = clamp(rawScore, 1, 10);
  let cappedBy = null;
  if (bodyPlacement && BODY_PLACEMENT_CAPS[bodyPlacement]) {
    const capInfo = BODY_PLACEMENT_CAPS[bodyPlacement];
    if (score > capInfo.cap) {
      cappedBy = { placement: bodyPlacement, cap: capInfo.cap, reason: capInfo.reason, scoreBeforeCap: Math.round(score * 10) / 10 };
      score = capInfo.cap;
    }
  }
  return {
    score: Math.round(score * 10) / 10,
    breakdown: { size: resolvedSize, sizeScore, imageComplexity: usedImageComplexity ? imageComplexity : null, usedImageComplexity, subjectId, subjectDelta: subjectAdj.delta, subjectReason: subjectAdj.reason, identityPreservation, identityDelta: identityAdj },
    cappedBy,
  };
}

function scoreToDetailLevel(score) { if (score <= 3) return "minimal"; if (score <= 7) return "medium"; return "maximum"; }
function scoreToDotDensity(score) { if (score <= 3) return "low"; if (score <= 7) return "medium"; return "high"; }

function resolveSimplification(args = {}) {
  const { score, breakdown, cappedBy } = computeScore(args);
  const detailLevel = scoreToDetailLevel(score);
  const dotDensity = scoreToDotDensity(score);
  const warnings = [];
  if (breakdown.subjectReason) warnings.push(breakdown.subjectReason);
  if (cappedBy) warnings.push(`سطح ساده‌سازی به‌دلیل محل قرارگیری (${cappedBy.placement}) از ${scoreToDetailLevel(cappedBy.scoreBeforeCap)} به ${detailLevel} کاهش یافت. دلیل: ${cappedBy.reason}`);
  if (breakdown.identityDelta > 0) warnings.push("به‌دلیل Identity Preservation بالا، امتیاز جزئیات کمی افزایش یافت تا شباهت بهتر حفظ شود.");
  if (!breakdown.usedImageComplexity) warnings.push("تحلیل تصویر در دسترس نبود؛ تصمیم فقط بر اساس سایز (و نوع سوژه/محل بدن در صورت وجود) گرفته شد.");
  return { detailLevel, dotDensity, score, warnings, breakdown, cappedBy };
}

/* ---------------- Step 3: Prompt Builder (پورت مستقیم، بدون fs) ---------------- */

const SUBJECT_IDS = ["vol_01", "vol_02", "vol_03", "vol_04", "vol_05", "vol_06", "vol_07"];

function dedupeList(list) { return [...new Set(list.map((s) => s.trim()).filter(Boolean))]; }

function mergeNegativePrompts(strings) {
  const terms = [];
  for (const s of strings) { if (!s) continue; for (const t of s.split(",")) { const c = t.trim(); if (c) terms.push(c); } }
  return dedupeList(terms).join(", ");
}

function resolveSharedFragment(modId, sharedModules, params) {
  const mod = sharedModules[modId];
  if (!mod) return null;
  if (mod.prompt_fragment) return mod.prompt_fragment;
  if (mod.variants) {
    if (modId === "mod_line") return mod.variants[params.lineWeight === "fine" ? "fine_line" : "bold_line"];
    if (modId === "mod_simplification") return mod.variants[params.detailLevel] || mod.variants.medium;
    if (modId === "mod_stippling") return mod.variants[params.dotDensity] || mod.variants.medium;
    const firstKey = Object.keys(mod.variants)[0];
    return mod.variants[firstKey];
  }
  return null;
}

function inferDefaults(input, subjectVol, styleVols) {
  const size = VALID_SIZES.includes(input.size) ? input.size : "M";
  const identityPreservation = input.identityPreservation || "standard";
  let simplificationWarnings = [];
  let detailLevel = input.detailLevel;
  let dotDensity = input.dotDensity;
  if (!detailLevel || !dotDensity) {
    const rec = resolveSimplification({ size, imageComplexity: input.imageComplexity ?? null, subjectId: subjectVol.volume.id, bodyPlacement: input.bodyPlacement || null, identityPreservation });
    detailLevel = detailLevel || rec.detailLevel;
    dotDensity = dotDensity || rec.dotDensity;
    simplificationWarnings = rec.warnings;
  }
  let lineWeight = input.lineWeight;
  if (!lineWeight) lineWeight = styleVols.some((v) => v.volume.id === "vol_08") ? "fine" : "bold";
  return { size, detailLevel, dotDensity, lineWeight, identityPreservation, simplificationWarnings };
}

function buildPrompt(input) {
  if (!input || !input.subject) throw new Error('ورودی "subject" اجباری است (یکی از vol_01 تا vol_07).');
  const index = DATA.volumes;
  const sharedModules = DATA.sharedModules;
  const subjectVol = index[input.subject];
  if (!subjectVol) throw new Error(`Subject Volume با id "${input.subject}" پیدا نشد.`);
  if (!SUBJECT_IDS.includes(input.subject)) throw new Error(`"${input.subject}" یک Subject Volume معتبر نیست.`);

  const requestedStyles = input.styles || [];
  const styleVols = []; const warnings = [];
  for (const sid of requestedStyles) {
    if (sid === "vol_10") continue;
    const v = index[sid];
    if (!v) { warnings.push(`Style Volume "${sid}" پیدا نشد و نادیده گرفته شد.`); continue; }
    if (SUBJECT_IDS.includes(sid)) { warnings.push(`"${sid}" یک Subject Volume است، نه Style — نادیده گرفته شد.`); continue; }
    styleVols.push(v);
  }

  const qcVol = index["vol_10"];
  const { simplificationWarnings, ...params } = inferDefaults(input, subjectVol, styleVols);
  warnings.push(...simplificationWarnings);

  const allVolumesForSharedLookup = [subjectVol, ...styleVols, qcVol];
  const sharedIdsUsed = dedupeList(allVolumesForSharedLookup.flatMap((v) => v.shared_modules_used || []));
  const sharedFragments = sharedIdsUsed.map((id) => resolveSharedFragment(id, sharedModules, params)).filter(Boolean);

  const knownSharedIds = new Set(Object.keys(sharedModules));
  function dedicatedModuleFragments(vol) {
    return (vol.modules || []).filter((m) => !knownSharedIds.has(m.id)).map((m) => m.prompt_fragment).filter(Boolean);
  }
  const subjectDedicated = dedicatedModuleFragments(subjectVol);
  const styleDedicated = styleVols.flatMap(dedicatedModuleFragments);

  const sections = [];
  sections.push(`### SUBJECT — ${subjectVol.volume.name} (${subjectVol.volume.name_fa})\n${subjectVol.volume.master_prompt}`);
  if (subjectDedicated.length) sections.push("### SUBJECT-SPECIFIC RULES\n" + subjectDedicated.join(" "));
  if (styleVols.length) {
    const styleHeader = styleVols.map((v) => `${v.volume.name} (${v.volume.name_fa})`).join(" + ");
    sections.push(`### STYLE LAYER — ${styleHeader}\n` + styleVols.map((v) => v.volume.master_prompt).join(" "));
    if (styleDedicated.length) sections.push("### STYLE-SPECIFIC RULES\n" + styleDedicated.join(" "));
  }
  sections.push("### SHARED EXECUTION RULES\n" + sharedFragments.join(" "));
  if (params.identityPreservation === "high") {
    sections.push("### IDENTITY PRESERVATION (HIGH)\nPrioritize exact likeness and structural fidelity to the reference image above stylistic simplification. When in conflict, identity accuracy takes precedence over decorative simplification.");
  }
  sections.push(`### SIZE & DENSITY PARAMETERS\nTarget tattoo size: ${params.size}. Detail level: ${params.detailLevel}. Stippling/dot density: ${params.dotDensity}. Line weight: ${params.lineWeight}.`);
  sections.push("### FINAL QUALITY PASS\n" + qcVol.volume.master_prompt);
  const finalPrompt = sections.join("\n\n");

  const negativeSources = [subjectVol.volume.negative_prompt, ...styleVols.map((v) => v.volume.negative_prompt), qcVol.volume.negative_prompt];
  const finalNegativePrompt = mergeNegativePrompts(negativeSources);

  const checklistSources = [...(subjectVol.volume.quality_checklist || []), ...styleVols.flatMap((v) => v.volume.quality_checklist || []), ...(qcVol.volume.quality_checklist || [])];
  const finalChecklist = dedupeList(checklistSources);

  return {
    meta: { subject: subjectVol.volume.id, subjectName: subjectVol.volume.name, subjectNameFa: subjectVol.volume.name_fa, styles: styleVols.map((v) => v.volume.id), styleNames: styleVols.map((v) => v.volume.name_fa), ...params },
    finalPrompt, negativePrompt: finalNegativePrompt, qualityChecklist: finalChecklist, warnings,
  };
}

/* ---------------- Step 4: Image Analyzer (پورت مستقیم، visionClient = Anthropic API) ---------------- */

const SUBJECT_VOLUMES = { vol_01: "Portrait", vol_02: "Animal", vol_03: "Flower & Botanical", vol_04: "Landscape", vol_05: "Skull & Anatomy", vol_06: "Mechanical & Biomechanical", vol_07: "Cover-up" };
const CONFIDENCE_THRESHOLD = 0.5;

const ANALYSIS_SYSTEM_PROMPT = `You are the Image Analyzer stage of a tattoo-stencil pipeline.
Analyze the reference image and respond with STRICT JSON only — no markdown fences, no preamble, no explanation outside the JSON object.

Classify the image against exactly these 7 subject categories:
${Object.entries(SUBJECT_VOLUMES).map(([id, name]) => `- ${id}: ${name}`).join("\n")}

Return this exact JSON shape:
{
  "detected_subject": { "volume_id": "<one of vol_01..vol_07>", "confidence": <0-1 float> },
  "alternate_subjects": [ { "volume_id": "<vol_id>", "confidence": <0-1 float> } ],
  "background_present": <boolean>,
  "estimated_complexity": <integer 1-10, 1=very simple/few lines, 10=extremely detailed>,
  "light_direction": "<top-left|top-right|top|left|right|front|back|unclear>",
  "identity_critical_regions": [ "<short region label, e.g. eyes, jawline, fur pattern>" ],
  "notes": "<short free-text note on ambiguity, occlusion, or low-quality areas, or empty string>",
  "visual_description": "<a detailed, specific 4-8 sentence description of exactly what is visible in THIS image — precise pose/angle/camera position, distinguishing features (exact markings, expression, unique shapes, asymmetries), notable texture zones, composition, and anything else an image-generation model would need to faithfully reproduce THIS SPECIFIC subject rather than a generic example of its category. Be concrete and observational, not generic.>"
}

Rules:
- confidence values across detected_subject + alternate_subjects need not sum to 1, they are independent estimates.
- If the image doesn't clearly fit any category, still pick the closest one and use a low confidence score.
- estimated_complexity should reflect linework/detail richness relevant to tattoo simplification, not general image resolution.
- identity_critical_regions should only be populated for subjects where likeness matters. Use an empty array otherwise.
- visual_description is critical: it must describe THIS exact image's unique visual content in concrete detail, not a generic description of the category.`;

function clampInt(value, min, max, fallback) { const n = Number.isFinite(value) ? Math.round(value) : fallback; return Math.min(max, Math.max(min, n)); }

function parseAnalysisResponse(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) throw new Error("پاسخ خالی از vision model دریافت شد.");
  const cleaned = rawText.trim().replace(/^```json\s*|^```\s*|```$/gi, "").trim();
  let parsed;
  try { parsed = JSON.parse(cleaned); } catch (e) { throw new Error("پاسخ vision model یک JSON معتبر نبود: " + e.message); }
  if (!parsed.detected_subject || !parsed.detected_subject.volume_id) throw new Error("فیلد detected_subject.volume_id در پاسخ مدل وجود ندارد.");
  if (!SUBJECT_VOLUMES[parsed.detected_subject.volume_id]) throw new Error(`volume_id نامعتبر: "${parsed.detected_subject.volume_id}"`);
  if (typeof parsed.detected_subject.confidence !== "number") throw new Error("confidence باید عددی باشد.");
  parsed.alternate_subjects = Array.isArray(parsed.alternate_subjects) ? parsed.alternate_subjects : [];
  parsed.background_present = typeof parsed.background_present === "boolean" ? parsed.background_present : true;
  parsed.estimated_complexity = clampInt(parsed.estimated_complexity, 1, 10, 5);
  parsed.light_direction = parsed.light_direction || "unclear";
  parsed.identity_critical_regions = Array.isArray(parsed.identity_critical_regions) ? parsed.identity_critical_regions : [];
  parsed.notes = typeof parsed.notes === "string" ? parsed.notes : "";
  parsed.visual_description = typeof parsed.visual_description === "string" ? parsed.visual_description : "";
  return parsed;
}

function deriveBuilderParams(analysis, ctx = {}) {
  const warnings = [];
  const confidence = analysis.detected_subject.confidence;
  if (confidence < CONFIDENCE_THRESHOLD) warnings.push(`تشخیص سوژه با اطمینان پایین انجام شد (${(confidence * 100).toFixed(0)}%: ${analysis.detected_subject.volume_id}). پیشنهاد می‌شود Subject را دستی تأیید کنید.`);
  if (analysis.background_present) warnings.push("تصویر ورودی دارای پس‌زمینه است؛ در پرامپت نهایی حذف می‌شود.");
  if (analysis.notes) warnings.push(`یادداشت تحلیلگر تصویر: ${analysis.notes}`);
  const identityPreservation = analysis.identity_critical_regions.length > 0 ? "high" : "standard";
  const simplification = resolveSimplification({ size: ctx.size, imageComplexity: analysis.estimated_complexity, subjectId: analysis.detected_subject.volume_id, bodyPlacement: ctx.bodyPlacement || null, identityPreservation });
  warnings.push(...simplification.warnings);
  return { recommendedSubject: analysis.detected_subject.volume_id, subjectConfidence: confidence, alternateSubjects: analysis.alternate_subjects, recommendedDetailLevel: simplification.detailLevel, recommendedDotDensity: simplification.dotDensity, recommendedIdentityPreservation: identityPreservation, lightDirection: analysis.light_direction, identityCriticalRegions: analysis.identity_critical_regions, warnings };
}


export {
  // Step 5
  resolveSimplification, computeScore, BODY_PLACEMENTS, BODY_PLACEMENT_CAPS, VALID_SIZES,
  // Step 3
  buildPrompt, SUBJECT_IDS,
  // Step 4 (parsing + param derivation; vision call is server-side)
  ANALYSIS_SYSTEM_PROMPT, SUBJECT_VOLUMES, CONFIDENCE_THRESHOLD, parseAnalysisResponse, deriveBuilderParams,
};
