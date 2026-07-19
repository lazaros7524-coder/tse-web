import { callGeminiVision } from "../../lib/aiClients";
import { ANALYSIS_SYSTEM_PROMPT, parseAnalysisResponse } from "../../lib/engine";

export const config = {
  api: { bodyParser: { sizeLimit: "10mb" } },
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { imageBase64, mediaType } = req.body || {};
    if (!imageBase64) return res.status(400).json({ error: "imageBase64 الزامی است." });
    const rawText = await callGeminiVision(ANALYSIS_SYSTEM_PROMPT, imageBase64, mediaType || "image/jpeg");
    const analysis = parseAnalysisResponse(rawText);
    return res.status(200).json({ analysis });
  } catch (err) {
    return res.status(500).json({ error: err.message || "خطای نامشخص در تحلیل تصویر." });
  }
}
