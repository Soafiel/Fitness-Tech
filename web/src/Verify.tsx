import { t } from "./i18n";
import { FormEvent, useEffect, useState } from "react";
import { api, message } from "./api";
import { Account } from "./Profile";

export type Challenge = { challenge: string; email: string };

type VerifyProps = {
    registration: Challenge;
    enter: (account: Account) => void;
    back: () => void;
};

export function Verify({ registration, enter, back }: VerifyProps) {
    const { challenge, email } = registration;
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [seconds, setSeconds] = useState(60);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        if (!seconds) return;
        const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
        return () => clearTimeout(timer);
    }, [seconds]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy || code.length !== 6) return;
        setBusy(true);
        setNotice("");
        try {
            enter(await api<Account>("/api/auth/verify", { challenge, code }));
        } catch (error) {
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    async function resend() {
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await api("/api/auth/resend", { challenge });
            setSeconds(60);
            setCode("");
            setNotice(t("Wysłaliśmy nowy kod. Poprzedni stracił ważność."));
        } catch (error) {
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    return <>
        <h1>{t("Potwierdź e-mail")}</h1>
        <p>{t("Wysłaliśmy kod na")} <b>{email}</b>. {t("Jeśli wiadomości nie ma w skrzynce, sprawdź folder ze spamem.")}</p>
        <form onSubmit={submit} aria-busy={busy}>
            <label>{t("Kod z wiadomości")}
                <input className="code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus
                    value={code} required minLength={6} placeholder="000000"
                    onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
            </label>
            <small>{t("Kod jest ważny 15 minut. Masz 5 prób.")}</small>
            {notice && <small role="status">{notice}</small>}
            {error && <div role="alert">{error}</div>}
            <button className="primary" disabled={busy || code.length !== 6}>{t("Potwierdź i zaloguj się")}</button>
            <button type="button" className="outline" disabled={busy || seconds > 0} onClick={resend}>
                {seconds ? t("Wyślij ponownie za ") + seconds + " s" : t("Wyślij nowy kod")}
            </button>
            <button type="button" className="link" disabled={busy} onClick={back}>{t("Wróć do rejestracji")}</button>
        </form>
    </>;
}
