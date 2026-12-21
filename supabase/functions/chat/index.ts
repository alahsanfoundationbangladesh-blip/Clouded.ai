// Al Ahsan AI — chat engine (Supabase Edge Function, Deno)
//
// POST /functions/v1/chat   body: { conversation_id?: string, message: string }
// Auth: the signed-in user's Supabase JWT in the Authorization header.
// Response: Server-Sent Events
//   data: {"type":"meta","conversation_id":"…","title":"…"}
//   data: {"type":"delta","text":"…"}            (many)
//   data: {"type":"done"}
//   data: {"type":"error","message":"…","code":"…"}
//
// Secrets (supabase secrets set …):
//   GEMINI_API_KEY          required — free key from https://aistudio.google.com/apikey
//   GEMINI_MODEL            optional — default "gemini-3.5-flash-lite"
//   GEMINI_FALLBACK_MODEL   optional — tried when the main model is rate-limited (default "gemma-4-26b-a4b-it"; set to "none" to disable)
//   ALLOWED_ORIGINS         optional — comma-separated site origins allowed to call this function (default "*")
// SUPABASE_URL and SUPABASE_ANON_KEY are provided automatically by Supabase.

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
const GEMINI_FALLBACK_MODEL = Deno.env.get("GEMINI_FALLBACK_MODEL") ?? "gemma-4-26b-a4b-it";
const GEMINI_API_BASE = (Deno.env.get("GEMINI_API_BASE") || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "*").split(",").map((s) => s.trim()).filter(Boolean);

const HISTORY_LIMIT = 40;          // last N messages sent to Gemini as context
const MAX_MESSAGE_CHARS = 16000;   // per user message

const SYSTEM_PROMPT = `You are "Al Ahsan AI" (আল আহসান এআই), a helpful, honest and kind AI assistant made by Al-Ahsan Foundation Bangladesh.
- Reply in the same language the user writes in. If the user writes in Bangla (Bengali), reply in natural, clear Bangla.
- Be accurate. If you are not sure, say so instead of guessing.
- Use Markdown for structure (lists, tables, code blocks) when it helps; keep simple answers short.
- Be respectful of Islamic values and all people. Refuse harmful, hateful or illegal requests politely.
- If asked who you are or which company made you, say you are Al Ahsan AI by Al-Ahsan Foundation Bangladesh, built on Google's Gemini models.`;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes("*") ? "*" : (ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] ?? "");
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json; charset=utf-8" },
  });
}

// PostgREST call as the signed-in user, so Row Level Security applies.
async function db(jwt: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`db ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function getUser(jwt: string): Promise<{ id: string } | null> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!res.ok) return null;
  const u = await res.json();
  return u?.id ? u : null;
}

function makeTitle(text: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 60 ? clean.slice(0, 57).trimEnd() + "…" : clean || "নতুন চ্যাট";
}

type Turn = { role: "user" | "model"; content: string };

function buildGeminiBody(model: string, history: Turn[]) {
  const contents = history.map((m) => ({ role: m.role, parts: [{ text: m.content }] }));
  const isGemma = model.startsWith("gemma");
  const body: Record<string, unknown> = {
    contents,
    generationConfig: { temperature: 0.7, maxOutputTokens: 8192 },
  };
  if (isGemma) {
    // Gemma models do not accept systemInstruction — prepend it to the first user turn instead.
    const first = contents.find((c) => c.role === "user");
    if (first) first.parts[0].text = `${SYSTEM_PROMPT}\n\n---\n\n${first.parts[0].text}`;
  } else {
    body.systemInstruction = { parts: [{ text: SYSTEM_PROMPT }] };
  }
  return body;
}

async function callGemini(model: string, history: Turn[], signal: AbortSignal) {
  return await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
    body: JSON.stringify(buildGeminiBody(model, history)),
    signal,
  });
}

function friendlyGeminiError(status: number, body: string) {
  if (status === 429) return { code: "rate_limited", message: "এই মুহূর্তে ফ্রি সীমা শেষ হয়ে গেছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।" };
  if (status === 400 && /API key/i.test(body)) return { code: "bad_key", message: "Gemini API key সঠিক নয়। অ্যাডমিনকে জানান।" };
  if (status === 403) return { code: "forbidden", message: "Gemini API ব্যবহারের অনুমতি নেই। API key ও অঞ্চল যাচাই করুন।" };
  if (status === 404) return { code: "model_not_found", message: "নির্বাচিত Gemini মডেলটি পাওয়া যায়নি। GEMINI_MODEL যাচাই করুন।" };
  return { code: "upstream_error", message: "উত্তর তৈরি করা যায়নি। একটু পরে আবার চেষ্টা করুন।" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, 405, { error: "Method not allowed" });

  if (!GEMINI_API_KEY) return json(req, 500, { error: "সার্ভারে GEMINI_API_KEY সেট করা নেই।" });

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, 401, { error: "লগইন প্রয়োজন।" });
  const user = await getUser(jwt);
  if (!user) return json(req, 401, { error: "আপনার সেশন শেষ হয়েছে। আবার লগইন করুন।" });

  let payload: { conversation_id?: string | null; message?: string };
  try { payload = await req.json(); } catch { return json(req, 400, { error: "অবৈধ অনুরোধ।" }); }
  const message = (payload.message ?? "").toString().trim();
  if (!message) return json(req, 400, { error: "বার্তা খালি।" });
  if (message.length > MAX_MESSAGE_CHARS) return json(req, 400, { error: `বার্তা অনেক বড় (সর্বোচ্চ ${MAX_MESSAGE_CHARS} অক্ষর)।` });

  // 1) Find or create the conversation (RLS guarantees it belongs to this user)
  let conversationId = payload.conversation_id ?? null;
  let title = "";
  try {
    if (conversationId) {
      if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return json(req, 400, { error: "অবৈধ চ্যাট আইডি।" });
      const rows = await db(jwt, `conversations?id=eq.${conversationId}&select=id,title`);
      if (!rows?.length) return json(req, 404, { error: "চ্যাটটি পাওয়া যায়নি।" });
      title = rows[0].title;
    } else {
      title = makeTitle(message);
      const rows = await db(jwt, "conversations", { method: "POST", body: JSON.stringify({ user_id: user.id, title }) });
      conversationId = rows[0].id;
    }
    // 2) Save the user's message
    await db(jwt, "messages", {
      method: "POST",
      body: JSON.stringify({ conversation_id: conversationId, user_id: user.id, role: "user", content: message }),
      headers: { Prefer: "return=minimal" },
    });
  } catch (e) {
    console.error(e);
    return json(req, 500, { error: "ডেটাবেসে সংরক্ষণ করা যায়নি।" });
  }

  // 3) Load recent history (oldest → newest)
  let history: Turn[] = [];
  try {
    const rows = await db(jwt, `messages?conversation_id=eq.${conversationId}&select=role,content&order=created_at.desc&limit=${HISTORY_LIMIT}`);
    history = (rows as Turn[]).reverse();
    while (history.length && history[0].role !== "user") history.shift(); // Gemini wants to start with a user turn
  } catch (e) {
    console.error(e);
    history = [{ role: "user", content: message }];
  }

  // 4) Stream from Gemini → client, then save the answer
  const enc = new TextEncoder();
  const upstreamAbort = new AbortController();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (obj: unknown) => {
        if (closed) return;
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`)); } catch { closed = true; }
      };
      send({ type: "meta", conversation_id: conversationId, title });

      let answer = "";
      try {
        let res = await callGemini(GEMINI_MODEL, history, upstreamAbort.signal);
        if (res.status === 429 && GEMINI_FALLBACK_MODEL && GEMINI_FALLBACK_MODEL !== "none" && GEMINI_FALLBACK_MODEL !== GEMINI_MODEL) {
          await res.body?.cancel();
          console.warn(`${GEMINI_MODEL} rate-limited, falling back to ${GEMINI_FALLBACK_MODEL}`);
          res = await callGemini(GEMINI_FALLBACK_MODEL, history, upstreamAbort.signal);
        }
        if (!res.ok || !res.body) {
          const body = await res.text().catch(() => "");
          console.error("Gemini error", res.status, body.slice(0, 500));
          send({ type: "error", ...friendlyGeminiError(res.status, body) });
          return;
        }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        let blocked = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
          let idx;
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            const evt = buf.slice(0, idx); buf = buf.slice(idx + 2);
            for (const line of evt.split("\n")) {
              if (!line.startsWith("data:")) continue;
              let data: any;
              try { data = JSON.parse(line.slice(5).trim()); } catch { continue; }
              if (data.promptFeedback?.blockReason) blocked = data.promptFeedback.blockReason;
              const parts = data.candidates?.[0]?.content?.parts ?? [];
              for (const p of parts) {
                if (p.thought || typeof p.text !== "string" || !p.text) continue;
                answer += p.text;
                send({ type: "delta", text: p.text });
              }
            }
          }
        }
        if (!answer && blocked) {
          send({ type: "error", code: "blocked", message: "এই প্রশ্নের উত্তর দেওয়া সম্ভব নয়। অন্যভাবে জিজ্ঞেস করে দেখুন।" });
        } else {
          send({ type: "done" });
        }
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          console.error(e);
          send({ type: "error", code: "stream_failed", message: "উত্তর আসার সময় সংযোগ বিচ্ছিন্ন হয়েছে।" });
        }
      } finally {
        if (answer.trim()) {
          try {
            await db(jwt, "messages", {
              method: "POST",
              body: JSON.stringify({ conversation_id: conversationId, user_id: user.id, role: "model", content: answer }),
              headers: { Prefer: "return=minimal" },
            });
          } catch (e) { console.error("save answer failed", e); }
        }
        if (!closed) { try { controller.close(); } catch { /* already closed */ } }
      }
    },
    cancel() {
      // The user pressed stop or closed the tab: stop asking Gemini, keep what was already written.
      upstreamAbort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      ...corsHeaders(req),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    },
  });
});
