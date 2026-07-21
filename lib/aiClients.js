/* ============================================================
   توابع سمت سرور برای اتصال به Google Gemini API (رایگان — بدون کارت بانکی).
   کلید API (GEMINI_API_KEY) فقط اینجا خوانده می‌شود، هرگز به کلاینت ارسال نمی‌شود.
   کلید رایگان را از https://aistudio.google.com/apikey بگیرید.
   ============================================================ */

import { InferenceClient } from "@huggingface/inference";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const VISION_MODEL = "gemini-3-flash-preview"; // تحلیل تصویر و اعتبارسنجی (متن + بینایی، رایگان)
const IMAGE_MODEL = "gemini-2.5-flash-image";   // تولید تصویر (Nano Banana، رایگان تا ۵۰۰ درخواست/روز)

function requireKey() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY تنظیم نشده است (کلید رایگان را از aistudio.google.com/apikey بگیرید و در Vercel اضافه کنید).");
  return apiKey;
}

// ---------- تحلیل تصویر مرجع (Step 4) ----------
export async function callGeminiVision(systemPrompt, imageBase64, mediaType) {
  const apiKey = requireKey();
  const url = `${GEMINI_BASE}/${VISION_MODEL}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: `${systemPrompt}\n\nAnalyze this reference image for the tattoo stencil pipeline.` },
            { inline_data: { mime_type: mediaType, data: imageBase64 } },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API خطا داد (${response.status}): ${errText}`);
  }
  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("\n");
  if (!text) throw new Error("Gemini پاسخ متنی برنگرداند.");
  return text;
}

// ---------- تولید تصویر با Hugging Face — FLUX.1 Kontext (رایگان، Image-to-Image واقعی — Step 6/7) ----------
// این مدل برخلاف Pollinations، تصویر مرجع را واقعاً می‌بیند و بر اساس آن ویرایش/بازسازی می‌کند.
// نیازمند HF_TOKEN رایگان از https://huggingface.co/settings/tokens
//
// نکته مهم: FLUX.1-Kontext-dev دیگر از طریق provider «hf-inference» سرو نمی‌شود؛
// الان فقط از طریق provider «fal-ai» در دسترس است. به همین دلیل از کتابخانه‌ی
// رسمی @huggingface/inference استفاده می‌کنیم که routing بین providerها را
// به‌صورت خودکار مدیریت می‌کند.
export async function generateImageGemini(prompt, negativePrompt, { dualLayer, imageBase64, mediaType } = {}) {
  const hfToken = process.env.HF_TOKEN;
  if (!hfToken) throw new Error("HF_TOKEN تنظیم نشده است (کلید رایگان را از huggingface.co/settings/tokens بگیرید و در Vercel اضافه کنید).");
  if (!imageBase64) throw new Error("برای تولید استنسیل واقعی، ابتدا باید یک تصویر مرجع آپلود کنید.");

  const client = new InferenceClient(hfToken);
  const inputBuffer = Buffer.from(imageBase64, "base64");

  async function generateOne(fullPrompt, label) {
    let resultBlob;
    try {
      resultBlob = await client.imageToImage({
        model: "black-forest-labs/FLUX.1-Kontext-dev",
        provider: "auto",
        inputs: new Blob([inputBuffer]),
        parameters: {
          prompt: fullPrompt,
          guidance_scale: 3.5,
        },
      });
    } catch (err) {
      const message = err?.message || "خطای نامشخص در تماس با Hugging Face Image API";
      throw new Error(`Hugging Face Image API خطا داد: ${message}`);
    }
    const arrayBuffer = await resultBlob.arrayBuffer();
    const outBase64 = Buffer.from(arrayBuffer).toString("base64");
    return { label, imageBase64: outBase64, mediaType: "image/png" };
  }

  const layers = [];
  layers.push(await generateOne(prompt, dualLayer ? "line-layer" : "stencil"));
  if (dualLayer) {
    const colorGuidePrompt = `${prompt}\n\nThis pass must render ONLY the light gray dashed color-splash reference guide layer (Layer 2), not the main stencil line.`;
    layers.push(await generateOne(colorGuidePrompt, "color-guide-layer"));
  }
  return { layers };
}

// ---------- اعتبارسنجی چک‌لیست کیفیت (Quality Loop — Step 6) ----------
export async function validateImageGemini(layers, qualityChecklist) {
  const apiKey = requireKey();
  if (!qualityChecklist || qualityChecklist.length === 0) {
    return { passed: true, failedItems: [], notes: "چک‌لیست کیفیت خالی بود؛ اعتبارسنجی رد نشد." };
  }
  const url = `${GEMINI_BASE}/${VISION_MODEL}:generateContent?key=${apiKey}`;
  const checklistText = qualityChecklist.map((c, i) => `${i + 1}. ${c}`).join("\n");

  const parts = [
    {
      text: `You are a strict tattoo-stencil quality reviewer. Review the attached image(s) against this checklist (in Persian):\n${checklistText}\n\nRespond with STRICT JSON only, no markdown fences:\n{"passed": <boolean, true only if ALL items pass>, "failedItems": ["<checklist item text that failed>"], "notes": "<short note in Persian>"}`,
    },
    ...layers.map((l) => ({ inline_data: { mime_type: l.mediaType || "image/png", data: l.imageBase64 } })),
  ];

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts }] }),
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini (validation) خطا داد (${response.status}): ${errText}`);
  }
  const data = await response.json();
  const respParts = data?.candidates?.[0]?.content?.parts || [];
  const raw = respParts.map((p) => p.text || "").join("\n");
  const cleaned = raw.trim().replace(/^```json\s*|^```\s*|```$/gi, "").trim();
  try {
    const parsed = JSON.parse(cleaned);
    return {
      passed: !!parsed.passed,
      failedItems: Array.isArray(parsed.failedItems) ? parsed.failedItems : [],
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
    };
  } catch (e) {
    return { passed: false, failedItems: [], notes: "پاسخ اعتبارسنجی قابل‌پارس نبود؛ برای بازبینی انسانی پرچم شد." };
  }
}
