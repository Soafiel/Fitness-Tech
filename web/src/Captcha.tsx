import { FormEvent, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { t } from "./i18n";

type Challenge = { id: string; question: string | null; siteKey: string | null };
type Widget = {
    render: (node: HTMLElement, options: Record<string, unknown>) => string;
    remove: (id: string) => void;
};

declare global {
    interface Window {
        turnstile?: Widget;
    }
}

const actions: Record<string, string> = {
    "/api/auth/login": "login",
    "/api/auth/register": "register",
    "/api/auth/forgot": "forgot",
    "/api/auth/resend": "resend",
    "/api/auth/nickname": "nickname",
    "/api/auth/google/start": "google",
    "/api/photo": "photo"
};

let script: Promise<Widget> | undefined;

function widget() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!script) {
        script = new Promise<Widget>((resolve, reject) => {
            const tag = document.createElement("script");
            const timer = setTimeout(() => reject(new Error()), 12000);
            tag.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
            tag.onload = () => {
                clearTimeout(timer);
                if (window.turnstile) resolve(window.turnstile);
                else reject(new Error());
            };
            tag.onerror = () => {
                clearTimeout(timer);
                reject(new Error());
            };
            document.head.appendChild(tag);
        }).catch(error => {
            script = undefined;
            throw error;
        });
    }
    return script;
}

function Captcha({ challenge, action, finish }: {
    challenge: Challenge;
    action: string;
    finish: (token?: string) => void;
}) {
    const node = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState(false);
    const [failed, setFailed] = useState(false);
    const [answer, setAnswer] = useState("");

    useEffect(() => {
        if (!active || !challenge.siteKey) return;
        let mounted = true;
        let id: string | undefined;
        widget().then(client => {
            if (!mounted || !node.current) return;
            const fail = () => { if (mounted) setFailed(true); };
            id = client.render(node.current, {
                sitekey: challenge.siteKey,
                cData: challenge.id,
                action,
                language: document.documentElement.lang,
                theme: document.documentElement.dataset.theme === "night" ? "dark" : "light",
                size: "flexible",
                callback: (token: string) => { if (mounted) finish(token); },
                "error-callback": fail,
                "expired-callback": fail,
                "timeout-callback": fail
            });
        }).catch(() => { if (mounted) setFailed(true); });
        return () => {
            mounted = false;
            if (id) window.turnstile?.remove(id);
        };
    }, [active, challenge, action, finish]);

    function submit(event: FormEvent) {
        event.preventDefault();
        if (answer) finish(answer);
    }

    return <div className="stack">
        <h2 id="captcha-title">{t("Weryfikacja CAPTCHA")}</h2>
        {challenge.question ? <form onSubmit={submit}>
            <label>{t("Podaj wynik")} <b>{challenge.question}</b>
                <input required inputMode="numeric" pattern="[0-9]{1,2}" autoComplete="off" autoFocus
                    value={answer} maxLength={2} onChange={event => setAnswer(event.target.value)} />
            </label>
            <button className="primary" disabled={!answer}>{t("Potwierdź wynik")}</button>
        </form> : <>
            <p>{t("Cloudflare Turnstile sprawdzi przeglądarkę i adres IP w celu ochrony przed botami.")}</p>
            <a href="https://www.cloudflare.com/turnstile-privacy-policy/" target="_blank" rel="noreferrer">{t("Prywatność w Cloudflare")}</a>
            {!active && <button className="primary" onClick={() => setActive(true)}>{t("Uruchom weryfikację")}</button>}
            <div ref={node} />
            {failed && <p role="alert">{t("Weryfikacja niedostępna. Zamknij okno i spróbuj ponownie.")}</p>}
        </>}
        <button type="button" className="link" onClick={() => finish()}>{t("Anuluj")}</button>
    </div>;
}

let pending = false;

export async function captchaHeaders(url: string, method: string): Promise<Record<string, string>> {
    if (method !== "POST" || !Object.hasOwn(actions, url)) return {};
    if (pending) throw new Error(t("Dokończ weryfikację CAPTCHA."));
    pending = true;
    try {
        const action = actions[url];
        const response = await fetch("/api/privacy/captcha", {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json", "X-Journal": "1" },
            body: JSON.stringify({ action }),
            signal: AbortSignal.timeout(10000)
        }).catch(() => undefined);
        if (!response?.ok) throw new Error(t("Nie udało się rozpocząć CAPTCHA. Spróbuj później."));
        const challenge: Challenge = await response.json();
        const dialog = document.createElement("dialog");
        dialog.className = "captcha-dialog";
        dialog.setAttribute("aria-labelledby", "captcha-title");
        document.body.appendChild(dialog);
        const root = createRoot(dialog);
        try {
            const token = await new Promise<string | undefined>(resolve => {
                dialog.oncancel = () => resolve(undefined);
                dialog.showModal();
                root.render(<Captcha challenge={challenge} action={action} finish={resolve} />);
            });
            if (!token) throw new Error(t("Weryfikacja anulowana."));
            return { "X-Captcha-Id": challenge.id, "X-Captcha-Response": token };
        } finally {
            dialog.close();
            root.unmount();
            dialog.remove();
        }
    } finally {
        pending = false;
    }
}
