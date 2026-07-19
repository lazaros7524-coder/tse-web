import { validateImageGemini } from "../../lib/aiClients";

export const config = {
  api: { bodyParser: { sizeLimit: "10mb" } },
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { layers, qualityChecklist } = req.body || {};
    if (!layers || !Array.isArray(layers)) return res.status(400).json({ error: "layers الزامی است." });
    const result = await validateImageGemini(layers, qualityChecklist || []);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || "خطای نامشخص در اعتبارسنجی تصویر." });
  }
}
