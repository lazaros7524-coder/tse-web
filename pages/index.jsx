import { useState, useRef, useMemo, useCallback } from "react";
import { DATA } from "../lib/data";
import {
  buildPrompt,
  resolveSimplification,
  BODY_PLACEMENTS,
  SUBJECT_IDS,
  deriveBuilderParams,
} from "../lib/engine";

const SUBJECT_LIST = SUBJECT_IDS.map((id) => DATA.volumes[id].volume);
const STYLE_IDS = ["vol_08", "vol_09", "vol_11", "vol_12", "vol_13", "vol_14", "vol_15", "vol_16", "vol_17", "vol_18", "vol_19", "vol_20"];
const STYLE_LIST = STYLE_IDS.map((id) => DATA.volumes[id].volume);
const SIZES = ["XS", "S", "M", "L", "XL"];
const DUAL_LAYER_STYLE_IDS = new Set(["vol_12"]);

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = () => reject(new Error("خواندن فایل با خطا مواجه شد."));
    r.readAsDataURL(file);
  });
}

function appendCorrectionEmphasis(prompt, failedItems, attemptNumber) {
  const list = (failedItems || []).map((i) => `- ${i}`).join("\n");
  return prompt + `\n\n### CORRECTION EMPHASIS (Retry ${attemptNumber})\nThe previous generation failed the following quality checks. Regenerate with explicit emphasis on fixing these:\n${list}`;
}

// ---------------- اتصال واقعی: Step 6/7 از طریق API route های سرور (کلید API فقط سمت سرور) ----------------
async function realImageGenClient(prompt, negativePrompt, { dualLayer, imageBase64, mediaType }) {
  const res = await fetch("/api/generate-image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, negativePrompt, dualLayer, imageBase64, mediaType }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "خطا در تولید تصویر.");
  return data; // { layers: [...] }
}

async function realValidationClient(layers, qualityChecklist) {
  const res = await fetch("/api/validate-image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ layers, qualityChecklist }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "خطا در اعتبارسنجی تصویر.");
  return data; // { passed, failedItems, notes }
}

async function generateStencilReal({ promptResult, maxAttempts = 3, onAttempt, imageBase64, mediaType }) {
  const dualLayer = ((promptResult.meta && promptResult.meta.styles) || []).some((id) => DUAL_LAYER_STYLE_IDS.has(id));
  let currentPrompt = promptResult.finalPrompt;
  const history = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const rawGen = await realImageGenClient(currentPrompt, promptResult.negativePrompt, { dualLayer, imageBase64, mediaType });
    const layers = rawGen.layers;
    const record = { attempt, layers };
    const validation = await realValidationClient(layers, promptResult.qualityChecklist);
    record.validation = validation;
    history.push(record);
    if (onAttempt) onAttempt([...history]);
    if (validation.passed) return { success: true, flaggedForReview: false, attempts: attempt, layers, history };
    if (attempt < maxAttempts) currentPrompt = appendCorrectionEmphasis(currentPrompt, validation.failedItems, attempt);
  }
  const last = history[history.length - 1];
  return { success: false, flaggedForReview: true, attempts: maxAttempts, layers: last.layers, history, reason: `پس از ${maxAttempts} تلاش، خروجی همچنان چک‌لیست کیفیت را رد کرد.` };
}

function Badge({ n }) {
  return <div style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--ink)", color: "var(--paper)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-display)", fontSize: 16, flexShrink: 0 }}>{n}</div>;
}

function Section({ n, title, subtitle, children }) {
  return (
    <section style={{ marginBottom: 40 }}>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginBottom: 18 }}>
        <Badge n={n} />
        <div>
          <h2 style={{ fontFamily: "var(--font-display)", fontSize: 26, letterSpacing: 0.5, margin: 0, color: "var(--ink)" }}>{title}</h2>
          {subtitle && <p style={{ margin: "4px 0 0", color: "var(--graphite)", fontSize: 14 }}>{subtitle}</p>}
        </div>
      </div>
      <div style={{ marginRight: 48, marginLeft: 0 }}>{children}</div>
    </section>
  );
}

function Chip({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      padding: "8px 16px", borderRadius: 999, border: `1.5px solid ${active ? "var(--crimson)" : "var(--line)"}`,
      background: active ? "var(--crimson)" : "transparent", color: active ? "#fff" : "var(--ink)",
      fontFamily: "var(--font-body)", fontSize: 13.5, cursor: "pointer", transition: "all .15s ease", fontWeight: active ? 600 : 400,
    }}>{children}</button>
  );
}

function WarningList({ warnings }) {
  if (!warnings || warnings.length === 0) return null;
  return (
    <ul style={{ margin: "12px 0 0", padding: 0, listStyle: "none" }}>
      {warnings.map((w, i) => (
        <li key={i} style={{ display: "flex", gap: 8, fontSize: 13, color: "var(--amber)", marginBottom: 6, lineHeight: 1.6 }}>
          <span style={{ flexShrink: 0 }}>▲</span><span>{w}</span>
        </li>
      ))}
    </ul>
  );
}

export default function TSEApp() {
  const fileRef = useRef(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [imageBase64, setImageBase64] = useState(null);
  const [mediaType, setMediaType] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [analyzeError, setAnalyzeError] = useState(null);

  const [subject, setSubject] = useState("");
  const [styles, setStyles] = useState([]);
  const [size, setSize] = useState("M");
  const [bodyPlacement, setBodyPlacement] = useState("");
  const [identityPreservation, setIdentityPreservation] = useState("standard");

  const [buildResult, setBuildResult] = useState(null);
  const [buildError, setBuildError] = useState(null);
  const [copied, setCopied] = useState(false);

  const [genRunning, setGenRunning] = useState(false);
  const [genHistory, setGenHistory] = useState([]);
  const [genResult, setGenResult] = useState(null);
  const [genError, setGenError] = useState(null);

  const recommended = useMemo(
    () => (analysis ? deriveBuilderParams(analysis, { size, bodyPlacement: bodyPlacement || null }) : null),
    [analysis, size, bodyPlacement]
  );

  const onFile = useCallback(async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setAnalysis(null); setAnalyzeError(null); setBuildResult(null);
    setGenResult(null); setGenHistory([]); setGenError(null);
    setImagePreview(URL.createObjectURL(file));
    setMediaType(file.type || "image/jpeg");
    const b64 = await fileToBase64(file);
    setImageBase64(b64);
  }, []);

  const runAnalysis = useCallback(async () => {
    if (!imageBase64) return;
    setAnalyzing(true); setAnalyzeError(null);
    try {
      const res = await fetch("/api/analyze-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64, mediaType: mediaType || "image/jpeg" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "خطا در تحلیل تصویر.");
      setAnalysis(data.analysis);
      if (!subject) setSubject(data.analysis.detected_subject.volume_id);
    } catch (err) {
      setAnalyzeError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }, [imageBase64, mediaType, subject]);

  const toggleStyle = (id) => setStyles((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));

  const runBuild = useCallback(() => {
    setBuildError(null); setGenResult(null); setGenHistory([]); setGenError(null);
    try {
      const input = {
        subject,
        styles,
        size,
        identityPreservation: recommended ? recommended.recommendedIdentityPreservation : identityPreservation,
        bodyPlacement: bodyPlacement || undefined,
        imageComplexity: analysis ? analysis.estimated_complexity : undefined,
      };
      const result = buildPrompt(input);
      if (analysis && analysis.visual_description) {
        result.finalPrompt =
          result.finalPrompt +
          `\n\n### IMAGE-SPECIFIC OBSERVATIONS (from this exact reference photo — must be reflected in the output regardless of style)\n${analysis.visual_description}`;
      }
      setBuildResult(result);
    } catch (err) {
      setBuildError(err.message);
    }
  }, [subject, styles, size, identityPreservation, bodyPlacement, analysis, recommended]);

  const copyPrompt = () => {
    if (!buildResult) return;
    navigator.clipboard.writeText(buildResult.finalPrompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const runGenerate = useCallback(async () => {
    if (!buildResult) return;
    setGenRunning(true); setGenError(null); setGenResult(null); setGenHistory([]);
    try {
      const result = await generateStencilReal({
        promptResult: buildResult,
        onAttempt: (h) => setGenHistory(h),
        imageBase64,
        mediaType: mediaType || "image/jpeg",
      });
      setGenResult(result);
    } catch (err) {
      setGenError(err.message);
    } finally {
      setGenRunning(false);
    }
  }, [buildResult, imageBase64, mediaType]);

  return (
    <div style={{
      "--paper": "#F6F5F1", "--ink": "#131215", "--crimson": "#9E1B24", "--graphite": "#6E6B66",
      "--line": "#DAD7CF", "--success": "#3E6B4F", "--amber": "#A9712B",
      "--font-display": "'Bebas Neue', 'Oswald', sans-serif", "--font-body": "'Inter', -apple-system, sans-serif", "--font-mono": "'IBM Plex Mono', monospace",
      background: "var(--paper)", color: "var(--ink)", minHeight: "100vh", fontFamily: "var(--font-body)",
      padding: "36px 20px 80px", direction: "rtl",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; }
        input, select, button { font-family: inherit; }
        select, input[type=text] { padding: 10px 12px; border-radius: 8px; border: 1.5px solid var(--line); background: #fff; font-size: 14px; color: var(--ink); }
        select:focus, input:focus, button:focus-visible { outline: 2px solid var(--crimson); outline-offset: 1px; }
        button { font-family: inherit; }
        ::selection { background: var(--crimson); color: #fff; }
      `}</style>

      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <header style={{ marginBottom: 46, borderBottom: "2px solid var(--ink)", paddingBottom: 22 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <h1 style={{ fontFamily: "var(--font-display)", fontSize: 46, letterSpacing: 1, margin: 0 }}>TSE — Tattoo Stencil Engine</h1>
            <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--graphite)", border: "1px solid var(--line)", padding: "4px 10px", borderRadius: 999 }}>LIVE · Gemini (رایگان)</span>
          </div>
          <p style={{ color: "var(--graphite)", fontSize: 15, marginTop: 8, maxWidth: 560 }}>
            تصویر مرجع را تحلیل کن، سوژه و سبک اجرا را انتخاب کن، پرامپت نهایی را بساز و استنسیل واقعی را تولید کن.
          </p>
        </header>

        <Section n={1} title="آپلود تصویر مرجع" subtitle="اختیاری — در صورت آپلود، سوژه و پارامترها به‌صورت خودکار پیشنهاد داده می‌شوند.">
          <div style={{ display: "flex", gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div onClick={() => fileRef.current?.click()} style={{
              width: 140, height: 140, borderRadius: 10, border: "2px dashed var(--line)", background: "#fff",
              display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", overflow: "hidden", flexShrink: 0,
            }}>
              {imagePreview ? <img src={imagePreview} alt="پیش‌نمایش" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ color: "var(--graphite)", fontSize: 13, textAlign: "center", padding: 10 }}>کلیک برای انتخاب تصویر</span>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{ display: "none" }} />
            <div style={{ flex: 1, minWidth: 220 }}>
              <button onClick={runAnalysis} disabled={!imageBase64 || analyzing} style={{
                padding: "10px 20px", borderRadius: 8, border: "none", background: !imageBase64 || analyzing ? "var(--line)" : "var(--ink)",
                color: "#fff", cursor: !imageBase64 || analyzing ? "not-allowed" : "pointer", fontSize: 14, fontWeight: 600,
              }}>{analyzing ? "در حال تحلیل…" : "تحلیل تصویر"}</button>

              {analyzeError && <p style={{ color: "var(--crimson)", fontSize: 13, marginTop: 10 }}>{analyzeError}</p>}

              {analysis && (
                <div style={{ marginTop: 14, background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: 14 }}>
                  <p style={{ margin: 0, fontSize: 13.5 }}>
                    سوژه‌ی تشخیص‌داده‌شده: <strong>{DATA.volumes[analysis.detected_subject.volume_id]?.volume.name_fa}</strong>{" "}
                    <span style={{ color: "var(--graphite)" }}>({(analysis.detected_subject.confidence * 100).toFixed(0)}٪ اطمینان)</span>
                  </p>
                  <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--graphite)" }}>پیچیدگی تخمینی: {analysis.estimated_complexity}/۱۰ — جهت نور: {analysis.light_direction}</p>
                  {analysis.visual_description && (
                    <p style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--ink)", background: "var(--paper)", padding: 10, borderRadius: 6, lineHeight: 1.7, direction: "ltr", textAlign: "left" }}>
                      <strong style={{ display: "block", marginBottom: 4, fontFamily: "var(--font-body)" }}>توصیف اختصاصی این عکس (وارد پرامپت نهایی می‌شود):</strong>
                      {analysis.visual_description}
                    </p>
                  )}
                  {recommended && <WarningList warnings={recommended.warnings} />}
                </div>
              )}
            </div>
          </div>
        </Section>

        <Section n={2} title="سوژه و سبک اجرا" subtitle="سوژه اجباری است؛ سبک(های) اجرایی اختیاری‌اند و روی سوژه اعمال می‌شوند.">
          <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 6 }}>سوژه (Subject)</label>
          <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ width: "100%", maxWidth: 320, marginBottom: 20 }}>
            <option value="">— انتخاب کنید —</option>
            {SUBJECT_LIST.map((v) => <option key={v.id} value={v.id}>{v.name_fa} ({v.name})</option>)}
          </select>

          <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 8 }}>سبک اجرایی (Style — اختیاری، چندتایی)</label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {STYLE_LIST.map((v) => (
              <Chip key={v.id} active={styles.includes(v.id)} onClick={() => toggleStyle(v.id)}>{v.name_fa}</Chip>
            ))}
          </div>
        </Section>

        <Section n={3} title="اندازه و پارامترها" subtitle="در صورت نبود ورودی صریح، این مقادیر از روی سایز (و تحلیل تصویر در صورت وجود) پیشنهاد می‌شوند.">
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
            <div>
              <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 8 }}>اندازه تاتو</label>
              <div style={{ display: "flex", gap: 8 }}>
                {SIZES.map((s) => <Chip key={s} active={size === s} onClick={() => setSize(s)}>{s}</Chip>)}
              </div>
            </div>
            <div>
              <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 6 }}>محل قرارگیری روی بدن (اختیاری)</label>
              <select value={bodyPlacement} onChange={(e) => setBodyPlacement(e.target.value)} style={{ minWidth: 180 }}>
                <option value="">— مشخص نشده —</option>
                {BODY_PLACEMENTS.map((p) => <option key={p.id} value={p.id}>{p.fa}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 13, fontWeight: 600, display: "block", marginBottom: 6 }}>حفظ هویت (Identity Preservation)</label>
              <select value={identityPreservation} onChange={(e) => setIdentityPreservation(e.target.value)} style={{ minWidth: 140 }}>
                <option value="standard">استاندارد</option>
                <option value="high">بالا</option>
              </select>
            </div>
          </div>
        </Section>

        <Section n={4} title="ساخت پرامپت نهایی">
          <button onClick={runBuild} disabled={!subject} style={{
            padding: "12px 26px", borderRadius: 8, border: "none", background: !subject ? "var(--line)" : "var(--crimson)",
            color: "#fff", cursor: !subject ? "not-allowed" : "pointer", fontSize: 15, fontWeight: 700,
          }}>ساخت پرامپت</button>
          {buildError && <p style={{ color: "var(--crimson)", fontSize: 13, marginTop: 10 }}>{buildError}</p>}

          {buildResult && (
            <div style={{ marginTop: 20 }}>
              <WarningList warnings={buildResult.warnings} />
              <div style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: 16, marginTop: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>Final Prompt</strong>
                  <button onClick={copyPrompt} style={{ background: "none", border: "1px solid var(--line)", borderRadius: 6, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}>{copied ? "کپی شد ✓" : "کپی"}</button>
                </div>
                <pre style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, background: "var(--paper)", padding: 10, borderRadius: 6, whiteSpace: "pre-wrap", direction: "ltr", textAlign: "left", maxHeight: 260, overflow: "auto" }}>{buildResult.finalPrompt}</pre>
                <p style={{ fontSize: 12, color: "var(--graphite)", marginTop: 10 }}>Negative: <span style={{ fontFamily: "var(--font-mono)" }}>{buildResult.negativePrompt}</span></p>
              </div>
            </div>
          )}
        </Section>

        <Section n={5} title="تولید استنسیل واقعی" subtitle="اتصال واقعی به Hugging Face (FLUX Kontext) با حلقه‌ی retry مطابق Volume 10، حداکثر ۳ تلاش. نیازمند آپلود تصویر مرجع در بخش ۱.">
          <button onClick={runGenerate} disabled={!buildResult || !imageBase64 || genRunning} style={{
            padding: "12px 26px", borderRadius: 8, border: "none", background: !buildResult || !imageBase64 || genRunning ? "var(--line)" : "var(--ink)",
            color: "#fff", cursor: !buildResult || !imageBase64 || genRunning ? "not-allowed" : "pointer", fontSize: 15, fontWeight: 700,
          }}>{genRunning ? "در حال تولید…" : "تولید استنسیل"}</button>
          {!imageBase64 && <p style={{ color: "var(--amber)", fontSize: 12.5, marginTop: 8 }}>▲ برای تولید واقعی، ابتدا در بخش ۱ یک تصویر مرجع آپلود کنید.</p>}

          {genError && <p style={{ color: "var(--crimson)", fontSize: 13, marginTop: 10 }}>{genError}</p>}

          {genHistory.length > 0 && (
            <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 14 }}>
              {genHistory.map((h) => (
                <div key={h.attempt} style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: 14 }}>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>
                    تلاش {h.attempt} — {h.validation.passed ? <span style={{ color: "var(--success)" }}>تأیید شد ✓</span> : <span style={{ color: "var(--crimson)" }}>رد شد ✕</span>}
                  </p>
                  {h.validation.notes && <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--graphite)" }}>{h.validation.notes}</p>}
                  <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                    {h.layers.map((l, i) => (
                      <div key={i} style={{ textAlign: "center" }}>
                        <img src={`data:${l.mediaType || "image/png"};base64,${l.imageBase64}`} alt={l.label} style={{ width: 220, height: 220, objectFit: "contain", borderRadius: 8, border: "1px solid var(--line)", background: "#fff" }} />
                        <p style={{ fontSize: 11, color: "var(--graphite)", marginTop: 4 }}>{l.label}</p>
                      </div>
                    ))}
                  </div>
                  {!h.validation.passed && h.validation.failedItems.length > 0 && (
                    <ul style={{ margin: "10px 0 0", paddingRight: 18, fontSize: 12, color: "var(--amber)" }}>
                      {h.validation.failedItems.map((f, i) => <li key={i}>{f}</li>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}

          {genResult && (
            <div style={{ marginTop: 16, padding: 14, borderRadius: 10, background: genResult.success ? "#EAF3EC" : "#FBEDEC", border: `1px solid ${genResult.success ? "var(--success)" : "var(--crimson)"}` }}>
              {genResult.success
                ? <p style={{ margin: 0, fontSize: 13.5, color: "var(--success)" }}>استنسیل با موفقیت تولید و تأیید شد (تلاش {genResult.attempts}).</p>
                : <p style={{ margin: 0, fontSize: 13.5, color: "var(--crimson)" }}>{genResult.reason} این خروجی برای بازبینی انسانی پرچم شد.</p>}
            </div>
          )}
        </Section>

        <footer style={{ borderTop: "1px solid var(--line)", paddingTop: 18, fontSize: 12, color: "var(--graphite)", textAlign: "center" }}>
          TSE — تحلیل تصویر، تولید و اعتبارسنجی تصویر همگی از طریق Google Gemini (رایگان) و API route های سرور با کلید محیطی Vercel انجام می‌شوند.
        </footer>
      </div>
    </div>
  );
}
