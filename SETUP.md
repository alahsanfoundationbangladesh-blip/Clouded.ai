# Al Ahsan AI — চালু করার ধাপ

কোড সম্পূর্ণ তৈরি। নিচের কাজগুলো আপনার নিজের অ্যাকাউন্টে করতে হবে (এগুলোতে আপনার পাসওয়ার্ড/গোপন key লাগে, তাই কোডে রাখা হয়নি)।

## ১. Supabase প্রজেক্ট তৈরি
1. https://supabase.com → **New project** তৈরি করুন।
2. **Project Settings → API** থেকে দুটি জিনিস কপি করুন: **Project URL** ও **anon public key**।
3. `js/config.js` ফাইলে বসান:
   ```js
   SUPABASE_URL: "https://xxxxxxxx.supabase.co",
   SUPABASE_ANON_KEY: "eyJ...",
   ```
   ⚠️ এখানে কখনো `service_role` key বা Gemini key বসাবেন না।

## ২. ডেটাবেস টেবিল তৈরি
Supabase Dashboard → **SQL Editor** → `supabase/migrations/20261221000000_al_ahsan_ai_init.sql` ফাইলের পুরো লেখা পেস্ট করে **Run** চাপুন।
(অথবা Supabase CLI থাকলে: `supabase link --project-ref <ref>` তারপর `supabase db push`)

## ৩. Google লগইন চালু
1. https://console.cloud.google.com → **APIs & Services → OAuth consent screen** সেট করুন (App name: Al Ahsan AI)।
2. **Credentials → Create credentials → OAuth client ID → Web application**।
3. **Authorized redirect URIs**-এ দিন: `https://xxxxxxxx.supabase.co/auth/v1/callback`
4. পাওয়া **Client ID** ও **Client Secret** → Supabase Dashboard → **Authentication → Sign In / Providers → Google** → Enable করে বসান।
5. Supabase → **Authentication → URL Configuration**:
   - **Site URL**: আপনার সাইটের ঠিকানা (যেমন `https://alahsanfoundationbangladesh-blip.github.io/Clouded.ai/`)
   - **Redirect URLs**-এ যোগ করুন: `https://<আপনার-সাইট>/chat.html` (লোকাল টেস্টের জন্য `http://localhost:8080/chat.html`)

## ৪. Gemini ফ্রি API key
1. https://aistudio.google.com/apikey → **Create API key**।
2. Supabase Dashboard → **Edge Functions → Secrets** (বা **Project Settings → Edge Functions**) → নতুন secret:
   - `GEMINI_API_KEY` = আপনার key
   - (ঐচ্ছিক) `GEMINI_MODEL` = `gemini-3.5-flash-lite` (ডিফল্ট; ফ্রি টিয়ারে দিনে প্রায় ৫০০ অনুরোধ)
   - (ঐচ্ছিক) `GEMINI_FALLBACK_MODEL` = `gemma-4-26b-a4b-it` (মূল মডেলের সীমা শেষ হলে এটি ব্যবহার হবে; বন্ধ রাখতে `none`)
   - (ঐচ্ছিক) `ALLOWED_ORIGINS` = `https://<আপনার-সাইট>` (শুধু আপনার সাইট থেকে কল করা যাবে)

## ৫. Gemini ইঞ্জিন (Edge Function) ডিপ্লয়
Supabase CLI দিয়ে (https://supabase.com/docs/guides/cli):
```bash
supabase login
supabase link --project-ref <আপনার-project-ref>
supabase functions deploy chat
```
CLI না থাকলে: Dashboard → **Edge Functions → Deploy a new function → Via Editor** → নাম `chat` → `supabase/functions/chat/index.ts`-এর লেখা পেস্ট করে Deploy। "Verify JWT" চালু রাখুন।

## ৬. সাইট প্রকাশ
যেকোনো static হোস্টিং চলবে। GitHub Pages-এ: রিপো → **Settings → Pages → Deploy from a branch → main / root** → Save।
লোকালি দেখতে: `python3 -m http.server 8080` তারপর `http://localhost:8080`।

## ৭. যাচাই
1. সাইট খুলুন → **Google দিয়ে চালিয়ে যান** → অ্যাকাউন্ট বাছাই করুন → চ্যাট পাতায় আসবেন।
2. একটি বার্তা পাঠান → উত্তর লাইভ আসবে, বাম পাশে চ্যাট তালিকায় যোগ হবে।
3. সমস্যা হলে: Supabase → **Edge Functions → chat → Logs** দেখুন।

## সাধারণ সমস্যা
| সমস্যা | সমাধান |
|---|---|
| "সেটআপ বাকি আছে" বার্তা | `js/config.js`-এ URL ও anon key বসানো হয়নি |
| Google লগইনের পর আবার লগইন পাতায় ফেরে | Supabase **Redirect URLs**-এ `.../chat.html` যোগ করুন |
| "redirect_uri_mismatch" | Google Console-এ redirect URI ঠিক `https://xxxx.supabase.co/auth/v1/callback` কিনা দেখুন |
| "ফ্রি সীমা শেষ" | Gemini ফ্রি টিয়ারের দৈনিক সীমা শেষ; প্যাসিফিক সময় মধ্যরাতে রিসেট হয় |
| "GEMINI_API_KEY সেট করা নেই" | ধাপ ৪ বাকি |
