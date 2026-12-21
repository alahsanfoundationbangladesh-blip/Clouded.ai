// Shared Supabase client for Al Ahsan AI (loaded after the supabase-js UMD bundle and config.js)
(function () {
  const cfg = window.AL_AHSAN_CONFIG || {};
  const configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  window.AlAhsan = {
    config: cfg,
    configured,
    client: configured
      ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
        })
      : null,
    pageUrl(file) {
      return new URL(file, window.location.href).href.split("#")[0].split("?")[0];
    },
  };
})();
