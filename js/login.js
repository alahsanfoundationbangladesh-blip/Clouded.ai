// Al Ahsan AI — login page logic (Google sign-in through Supabase Auth)
(async function () {
  const { client, configured, pageUrl } = window.AlAhsan;
  const btn = document.getElementById("google-btn");
  const label = document.getElementById("google-label");
  const notice = document.getElementById("notice");

  function showNotice(text) {
    notice.textContent = text;
    notice.classList.add("show");
  }

  if (!configured) {
    btn.disabled = true;
    showNotice("সেটআপ বাকি আছে: js/config.js ফাইলে SUPABASE_URL ও SUPABASE_ANON_KEY বসান। বিস্তারিত SETUP.md ফাইলে আছে।");
    return;
  }

  // OAuth error returned in the URL (e.g. user cancelled)
  const params = new URLSearchParams(window.location.search + "&" + window.location.hash.slice(1));
  if (params.get("error_description")) {
    showNotice("লগইন সম্পন্ন হয়নি: " + params.get("error_description"));
  }

  // Already signed in → go straight to the chat
  const { data } = await client.auth.getSession();
  if (data.session) {
    window.location.replace(pageUrl("chat.html"));
    return;
  }

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    label.textContent = "Google-এ নিয়ে যাওয়া হচ্ছে…";
    btn.insertAdjacentHTML("afterbegin", '<span class="spinner" aria-hidden="true"></span>');
    btn.querySelector("svg").style.display = "none";
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: pageUrl("chat.html"), queryParams: { prompt: "select_account" } },
    });
    if (error) {
      btn.disabled = false;
      btn.querySelector(".spinner")?.remove();
      btn.querySelector("svg").style.display = "";
      label.textContent = "Google দিয়ে চালিয়ে যান";
      showNotice("লগইন শুরু করা যায়নি: " + error.message);
    }
  });
})();
