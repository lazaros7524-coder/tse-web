# TSE — Tattoo Stencil Engine (نسخه‌ی وب واقعی — سرویس‌های رایگان)

این پروژه نسخه‌ی Next.js پروژه‌ی TSE است؛ به‌جای Artifact شبیه‌سازی‌شده، به سرویس‌های رایگان واقعی وصل می‌شود:

- **تحلیل تصویر مرجع (Step 4):** Google Gemini (`gemini-3-flash-preview`, vision)
- **تولید واقعی استنسیل (Step 6/7):** Hugging Face — مدل `FLUX.1-Kontext-dev` (Image-to-Image واقعی؛ تصویر آپلودی شما را می‌بیند و بازسازی می‌کند)
- **اعتبارسنجی چک‌لیست کیفیت (Step 6):** همان مدل Gemini (vision)

هر دو کلید کاملاً **رایگان** هستند و نیازی به کارت بانکی ندارند.

کلیدها فقط در API route های سرور (`pages/api/*`) خوانده می‌شوند و هرگز به مرورگر ارسال نمی‌شوند.

## دریافت کلیدهای رایگان

**۱. Gemini (تحلیل تصویر):**
1. به [aistudio.google.com/apikey](https://aistudio.google.com/apikey) بروید.
2. با حساب Google وارد شوید و «Create API key» بزنید.

**۲. Hugging Face (تولید تصویر):**
1. به [huggingface.co/join](https://huggingface.co/join) بروید و یک حساب رایگان بسازید.
2. به [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens) بروید.
3. روی «New token» بزنید، نوع دسترسی را «Read» یا «Fine-grained → Inference Providers» انتخاب کنید، و توکن را کپی کنید (چیزی شبیه `hf_...`).

## اجرای محلی

```bash
npm install
cp .env.example .env.local   # سپس GEMINI_API_KEY و HF_TOKEN را وارد کنید
npm run dev
```

سپس http://localhost:3000 را باز کنید.

## استقرار روی Vercel

1. این پوشه را در یک ریپازیتوری Git (GitHub) قرار دهید.
2. در [vercel.com](https://vercel.com) پروژه را Import کنید.
3. در Environment Variables، دو متغیر اضافه کنید:
   - `GEMINI_API_KEY`
   - `HF_TOKEN`
4. Deploy بزنید.

## ساختار پروژه

```
tse-web/
  lib/
    data.js        ← ۲۰ Volume + shared_modules
    engine.js       ← Prompt Builder (Step 3) + Simplification Rules (Step 5) + پارس تحلیل تصویر (Step 4)
    aiClients.js    ← callGeminiVision (تحلیل)، generateImageGemini (تولید واقعی با HF FLUX Kontext)، validateImageGemini (اعتبارسنجی)
  pages/
    index.jsx       ← رابط کاربری کامل — آپلود تصویر اجباری برای تولید واقعی
    api/
      analyze-image.js   ← Step 4
      generate-image.js  ← Step 6/7 (تصویر آپلودی + پرامپت را به HF می‌فرستد)
      validate-image.js  ← Step 6
```

## نکات مهم

- برخلاف نسخه‌های قبلی، تولید استنسیل الان **نیازمند آپلود تصویر مرجع** است (بدون تصویر، دکمه‌ی «تولید استنسیل» غیرفعال می‌ماند)، چون مدل FLUX Kontext یک مدل ویرایش تصویر است، نه تولید از صفر.
- سرویس رایگان Hugging Face ممکن است در ساعات شلوغ کند یا در صف باشد؛ در صورت خطا، چند لحظه بعد دوباره امتحان کنید.
- در صورت نیاز به کیفیت/سرعت بالاتر در آینده، می‌توان به مدل‌های پولی (مثل Gemini Nano Banana با صورت‌حساب فعال) مهاجرت کرد؛ فقط کافی‌ست تابع `generateImageGemini` در `lib/aiClients.js` جایگزین شود.
