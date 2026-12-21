// Al Ahsan AI — chat app (conversations in Supabase, answers streamed from the `chat` Edge Function → Google Gemini)
(async function () {
  const { client, configured, config, pageUrl } = window.AlAhsan;
  const $ = (id) => document.getElementById(id);
  const els = {
    app: $("app"), boot: $("boot"), list: $("chat-list"), welcome: $("welcome"), thread: $("thread"),
    messages: $("messages"), form: $("composer"), input: $("input"), send: $("send-btn"),
    home: $("composer-home"), dock: $("composer-dock"), note: $("composer-note"), title: $("topbar-title"),
    greeting: $("greeting"), menu: $("chat-menu"), toast: $("toast"),
  };

  if (!configured) { window.location.replace(pageUrl("index.html")); return; }

  // ---------- Auth gate ----------
  const { data: { session: initial } } = await client.auth.getSession();
  if (!initial) { window.location.replace(pageUrl("index.html")); return; }
  let session = initial;
  client.auth.onAuthStateChange((event, s) => {
    if (event === "SIGNED_OUT" || !s) { window.location.replace(pageUrl("index.html")); return; }
    session = s;
  });
  // Clean OAuth leftovers (?code=…) from the address bar
  if (new URLSearchParams(location.search).has("code")) history.replaceState(null, "", pageUrl("chat.html"));

  const user = session.user;
  const meta = user.user_metadata || {};
  const fullName = meta.full_name || meta.name || (user.email || "").split("@")[0];
  const firstName = fullName.split(" ")[0];
  $("user-name").textContent = fullName;
  $("user-email").textContent = user.email || "";
  const avatar = $("avatar");
  if (meta.avatar_url || meta.picture) {
    const img = new Image(); img.alt = ""; img.referrerPolicy = "no-referrer";
    img.src = meta.avatar_url || meta.picture;
    img.onerror = () => { avatar.textContent = initials(fullName); };
    avatar.appendChild(img);
  } else avatar.textContent = initials(fullName);
  els.greeting.textContent = greetingText() + (firstName ? ", " + firstName : "");

  // ---------- State ----------
  let conversations = [];
  let currentId = null;
  let streaming = null; // AbortController while an answer streams
  let menuFor = null;

  marked.setOptions({ gfm: true, breaks: true });
  const renderMd = (t) => DOMPurify.sanitize(marked.parse(t || ""));

  // ---------- Helpers ----------
  function initials(n) { return (n || "?").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase(); }
  function greetingText() {
    const h = new Date().getHours();
    if (h < 5) return "শুভ রাত্রি";
    if (h < 12) return "শুভ সকাল";
    if (h < 16) return "শুভ দুপুর";
    if (h < 19) return "শুভ বিকেল";
    return "শুভ সন্ধ্যা";
  }
  function toast(text) {
    els.toast.textContent = text; els.toast.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => els.toast.classList.remove("show"), 2600);
  }
  function setMode(hasThread) {
    els.welcome.hidden = hasThread;
    els.thread.hidden = !hasThread;
    els.dock.hidden = !hasThread;
    els.note.hidden = !hasThread;
    (hasThread ? els.dock : els.home).appendChild(els.form);
  }
  function scrollToEnd(force) {
    const t = els.thread;
    const near = t.scrollHeight - t.scrollTop - t.clientHeight < 160;
    if (force || near) t.scrollTop = t.scrollHeight;
  }
  function autosize() {
    els.input.style.height = "auto";
    els.input.style.height = Math.min(els.input.scrollHeight, 240) + "px";
    els.send.disabled = !streaming && !els.input.value.trim();
  }
  function setStreaming(ctrl) {
    streaming = ctrl;
    els.send.classList.toggle("stop", !!ctrl);
    els.send.setAttribute("aria-label", ctrl ? "থামান" : "পাঠান");
    els.send.innerHTML = ctrl
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    autosize();
  }
  function closeSidebarMobile() { els.app.classList.remove("sidebar-open"); }

  // ---------- Sidebar ----------
  async function loadConversations() {
    const { data, error } = await client.from("conversations")
      .select("id,title,updated_at").order("updated_at", { ascending: false }).limit(100);
    if (error) { toast("চ্যাটের তালিকা আনা যায়নি"); console.error(error); return; }
    conversations = data || [];
    renderList();
  }
  function renderList() {
    els.list.innerHTML = "";
    if (!conversations.length) {
      els.list.innerHTML = '<li class="chat-empty">এখনো কোনো চ্যাট নেই</li>';
      return;
    }
    for (const c of conversations) {
      const li = document.createElement("li");
      li.className = "chat-item" + (c.id === currentId ? " active" : "");
      const a = document.createElement("a");
      a.href = "chat.html?c=" + c.id; a.textContent = c.title || "নতুন চ্যাট"; a.title = c.title || "";
      a.addEventListener("click", (e) => { e.preventDefault(); openConversation(c.id, true); closeSidebarMobile(); });
      const mb = document.createElement("button");
      mb.type = "button"; mb.className = "icon-btn menu-btn"; mb.setAttribute("aria-label", "অপশন");
      mb.setAttribute("aria-haspopup", "menu"); mb.setAttribute("aria-expanded", "false");
      mb.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
      mb.addEventListener("click", (e) => { e.stopPropagation(); openMenu(c.id, mb); });
      li.append(a, mb); els.list.appendChild(li);
    }
  }
  function openMenu(id, anchor) {
    closeMenu();
    menuFor = { id, anchor };
    anchor.setAttribute("aria-expanded", "true");
    const r = anchor.getBoundingClientRect();
    els.menu.style.top = r.bottom + 4 + "px";
    els.menu.style.left = Math.min(r.left, window.innerWidth - 170) + "px";
    els.menu.classList.add("show");
  }
  function closeMenu() {
    if (menuFor) menuFor.anchor.setAttribute("aria-expanded", "false");
    menuFor = null; els.menu.classList.remove("show");
  }
  document.addEventListener("click", (e) => { if (!els.menu.contains(e.target)) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  els.menu.addEventListener("click", async (e) => {
    const action = e.target.closest("button")?.dataset.action;
    if (!action || !menuFor) return;
    const id = menuFor.id; closeMenu();
    const conv = conversations.find((c) => c.id === id);
    if (action === "rename") {
      const title = prompt("চ্যাটের নতুন নাম", conv?.title || "");
      if (!title || !title.trim()) return;
      const { error } = await client.from("conversations").update({ title: title.trim().slice(0, 120) }).eq("id", id);
      if (error) return toast("নাম বদলানো যায়নি");
      conv.title = title.trim(); renderList(); if (id === currentId) els.title.textContent = conv.title;
    } else if (action === "delete") {
      if (!confirm("এই চ্যাটটি মুছে ফেলবেন? এটি আর ফেরত আনা যাবে না।")) return;
      const { error } = await client.from("conversations").delete().eq("id", id);
      if (error) return toast("মুছে ফেলা যায়নি");
      conversations = conversations.filter((c) => c.id !== id);
      if (id === currentId) newChat(true); else renderList();
      toast("চ্যাট মুছে ফেলা হয়েছে");
    }
  });

  // ---------- Messages ----------
  function addUserMessage(text) {
    const div = document.createElement("div");
    div.className = "msg msg-user";
    const b = document.createElement("div"); b.className = "bubble"; b.textContent = text;
    div.appendChild(b); els.messages.appendChild(div);
  }
  function addAiMessage(text) {
    const div = document.createElement("div");
    div.className = "msg msg-ai";
    div.innerHTML = '<img class="ai-mark" src="images/logo-mark.svg" alt=""><div class="content" style="flex:1;min-width:0"><div class="body"></div><div class="msg-actions"></div></div>';
    const body = div.querySelector(".body");
    const actions = div.querySelector(".msg-actions");
    const api = {
      el: div, text: text || "",
      set(t, live) { api.text = t; body.innerHTML = renderMd(t) + (live ? '<span class="cursor"></span>' : ""); },
      error(msg) { const e = document.createElement("div"); e.className = "msg-error"; e.textContent = msg; body.appendChild(e); },
      finish() {
        body.querySelector(".cursor")?.remove();
        if (!api.text) return;
        actions.innerHTML = '<button class="icon-btn" type="button" aria-label="কপি করুন" title="কপি করুন"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg></button>';
        actions.firstChild.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(api.text); toast("কপি হয়েছে"); } catch { toast("কপি করা যায়নি"); }
        });
      },
    };
    api.set(text || "", false);
    els.messages.appendChild(div);
    return api;
  }

  async function openConversation(id, push) {
    if (streaming) streaming.abort();
    currentId = id;
    if (push) history.pushState({ c: id }, "", "chat.html?c=" + id);
    renderList();
    const conv = conversations.find((c) => c.id === id);
    els.title.textContent = conv?.title || "";
    document.title = (conv?.title ? conv.title + " · " : "") + "Al Ahsan AI";
    els.messages.innerHTML = "";
    setMode(true);
    const { data, error } = await client.from("messages")
      .select("id,role,content,created_at").eq("conversation_id", id).order("created_at", { ascending: true });
    if (currentId !== id) return;
    if (error || !data) { toast("চ্যাট খোলা যায়নি"); return newChat(true); }
    if (!data.length && !conv) return newChat(true);
    for (const m of data) {
      if (m.role === "user") addUserMessage(m.content);
      else addAiMessage(m.content).finish();
    }
    scrollToEnd(true);
    els.input.focus();
  }

  function newChat(replace) {
    if (streaming) streaming.abort();
    currentId = null;
    const url = pageUrl("chat.html");
    replace ? history.replaceState(null, "", url) : history.pushState(null, "", url);
    els.messages.innerHTML = ""; els.title.textContent = ""; document.title = "Al Ahsan AI";
    setMode(false); renderList(); els.input.focus();
  }

  // ---------- Sending ----------
  async function send(text) {
    setMode(true);
    addUserMessage(text);
    const ai = addAiMessage("");
    ai.set("", true);
    scrollToEnd(true);
    const ctrl = new AbortController();
    setStreaming(ctrl);
    let acc = "";
    try {
      const { data: { session: s } } = await client.auth.getSession();
      const res = await fetch(config.SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + (s || session).access_token,
          apikey: config.SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ conversation_id: currentId, message: text }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        let msg = "সার্ভার থেকে উত্তর পাওয়া যায়নি (" + res.status + ")।";
        try { const j = await res.json(); if (j.error) msg = j.error; } catch {}
        throw new Error(msg);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (ev.type === "meta" && ev.conversation_id) {
            if (!currentId) {
              currentId = ev.conversation_id;
              history.replaceState({ c: currentId }, "", "chat.html?c=" + currentId);
              conversations.unshift({ id: currentId, title: ev.title, updated_at: new Date().toISOString() });
              els.title.textContent = ev.title; document.title = ev.title + " · Al Ahsan AI";
              renderList();
            }
          } else if (ev.type === "delta") {
            acc += ev.text; ai.set(acc, true); scrollToEnd(false);
          } else if (ev.type === "error") {
            throw new Error(ev.message || "উত্তর তৈরি করা যায়নি।");
          }
        }
      }
      ai.set(acc, false);
      if (!acc) ai.error("কোনো উত্তর আসেনি। আবার চেষ্টা করুন।");
    } catch (err) {
      ai.set(acc, false);
      if (err.name !== "AbortError") ai.error(err.message || "নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।");
    } finally {
      ai.finish();
      setStreaming(null);
      // keep the list order fresh
      const c = conversations.find((x) => x.id === currentId);
      if (c) { c.updated_at = new Date().toISOString(); conversations = [c, ...conversations.filter((x) => x !== c)]; renderList(); }
    }
  }

  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (streaming) { streaming.abort(); return; }
    const text = els.input.value.trim();
    if (!text) return;
    els.input.value = ""; autosize();
    send(text);
  });
  els.input.addEventListener("input", autosize);
  els.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); els.form.requestSubmit(); }
  });
  $("suggestions").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    els.input.value = b.textContent; autosize(); els.input.focus();
  });
  $("new-chat").addEventListener("click", () => { newChat(false); closeSidebarMobile(); });
  $("collapse-btn").addEventListener("click", () => {
    if (window.matchMedia("(max-width:768px)").matches) closeSidebarMobile();
    else els.app.classList.add("sidebar-collapsed");
  });
  $("open-sidebar").addEventListener("click", () => {
    if (window.matchMedia("(max-width:768px)").matches) els.app.classList.add("sidebar-open");
    else els.app.classList.remove("sidebar-collapsed");
  });
  $("scrim").addEventListener("click", closeSidebarMobile);
  $("signout-btn").addEventListener("click", async () => {
    await client.auth.signOut();
    window.location.replace(pageUrl("index.html"));
  });
  window.addEventListener("popstate", () => {
    const id = new URLSearchParams(location.search).get("c");
    id ? openConversation(id, false) : newChat(true);
  });

  // ---------- Start ----------
  await loadConversations();
  const startId = new URLSearchParams(location.search).get("c");
  if (startId) await openConversation(startId, false); else newChat(true);
  els.boot.classList.add("hide");
})();
