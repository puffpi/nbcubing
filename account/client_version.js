// One report per authenticated session and client kind. Never send device IDs or credentials in the payload.
(() => {
    const label = document.getElementById('site-version');
    const bundled = !!document.querySelector('link[href^="android.css"]');
    const android = !!window.NBApp || bundled;
    // In the online Android shell, the initial HTML version belongs to the website.
    // android_runtime.js replaces this text after the installed package answers "system".
    let version = window.NBApp ? '' : label.textContent.trim();
    let last, retry;
    const interval = 15 * 60 * 1000;

    function owner() {
        return accountProfile && !forumUser?.is_anonymous && forumUser?.id === accountProfile.user_id
            ? accountProfile.user_id : null;
    }
    async function report() {
        const id = owner();
        if (!id) {
            clearTimeout(retry);
            last = null;
            return;
        }
        if (!version || document.hidden || !navigator.onLine) return;
        if (last?.id === id && last.version === version && Date.now() - last.time < interval) return;
        clearTimeout(retry);
        const request = last = {id, version, time:Date.now()};
        try {
            const client = await ensureForumClient();
            if (last !== request || owner() !== id) return;
            const {error} = await client.rpc('report_client_version', {
                client_kind:android ? 'android' : 'web', client_version:version
            });
            if (error) throw error;
        } catch {
            // A failed report must never interrupt sign-in or timer use.
            if (last !== request) return;
            last = null;
            retry = setTimeout(report, interval);
        }
    }
    if (window.NBApp) {
        const observer = new MutationObserver(() => {
            version = label.textContent.trim();
            void report();
        });
        observer.observe(label, {childList:true, characterData:true, subtree:true});
        // Online mode can inject its native listener before deferred site scripts start.
        if (window.__nbAppRuntime) {
            try { window.NBApp.postMessage('system'); } catch { /* Wait for the native reply. */ }
        }
    }
    window.addEventListener('account-identity-changed', report);
    window.addEventListener('pageshow', report);
    window.addEventListener('online', report);
    document.addEventListener('visibilitychange', report);
    void report();
})();
