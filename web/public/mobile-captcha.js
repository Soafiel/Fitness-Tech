window.addEventListener("load", () => {
    const params = new URLSearchParams(location.hash.slice(1));
    const action = params.get("action");
    const id = params.get("id");
    const sitekey = params.get("site");
    const send = token => window.ReactNativeWebView?.postMessage(JSON.stringify({ id, token }));
    if (!window.turnstile || !["login", "register", "photo"].includes(action) || !id || !sitekey) {
        send("");
        return;
    }
    window.turnstile.render("#challenge", {
        sitekey,
        action,
        cData: id,
        language: "pl",
        size: "flexible",
        callback: send,
        "error-callback": () => send(""),
        "expired-callback": () => send("")
    });
});
