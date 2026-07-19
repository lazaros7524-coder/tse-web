import { generateImageGemini } from "../../lib/aiClients";

export const config = {
  api: { bodyParser: { sizeLimit: "10mb" } },
  maxDuration: 60,
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { prompt, negativePrompt, dualLayer, imageBase64, mediaType } = req.body || {};
    if (!prompt) return res.status(400).json({ error: "prompt الزامی است." });
    const result = await generateImageGemini(prompt, negativePrompt || "", {
      dualLayer: !!dualLayer,
      imageBase64,
      mediaType,
    });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || "خطای نامشخص در تولید تصویر." });
  }
}
