# Al Ahsan AI

**Al Ahsan AI** (আল আহসান এআই) — আল-আহসান ফাউন্ডেশন বাংলাদেশের AI চ্যাট সহকারী।

- 🔐 **Google দিয়ে লগইন** — Supabase Auth
- 🤖 **উত্তর তৈরি করে Google Gemini** (ফ্রি API key) — Supabase Edge Function-এর মাধ্যমে, key কখনো ব্রাউজারে যায় না
- 💬 **চ্যাট সংরক্ষণ** — Supabase Postgres, Row Level Security দিয়ে প্রত্যেক ব্যবহারকারীর চ্যাট আলাদা ও গোপন
- ⚡ **লাইভ স্ট্রিমিং উত্তর**, Markdown (টেবিল, কোড), থামানো, কপি, চ্যাটের নাম বদল ও মুছে ফেলা
- 📱 মোবাইল ও ডেস্কটপ দুটোতেই চলে; কোনো build step লাগে না (শুধু static ফাইল)

## ফাইল কাঠামো

```
index.html                 লগইন পাতা
chat.html                  চ্যাট অ্যাপ
privacy.html               গোপনীয়তা নীতি (খসড়া)
css/style.css              থিম
js/config.js               ← Supabase URL ও anon key এখানে বসাবেন
js/supabase.js             Supabase client
js/login.js                Google লগইন
js/chat.js                 চ্যাট, স্ট্রিমিং, ইতিহাস
images/                    লোগো, আইকন, ছবি
supabase/migrations/       ডেটাবেস টেবিল ও নিরাপত্তা নিয়ম
supabase/functions/chat/   Gemini ইঞ্জিন (Edge Function)
```

চালু করার ধাপগুলো **[SETUP.md](SETUP.md)** ফাইলে আছে।
