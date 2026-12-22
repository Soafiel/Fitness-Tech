import { usePage } from "./site";
import { t } from "./i18n";
import { FormEvent, useEffect, useState } from "react";
import { api, ApiError, message } from "./api";
import { Policies, version } from "./Policies";
import { Terms } from "./Privacy";
import { Availability, useAvailability } from "./Availability";
import { Account, Nickname } from "./Profile";
import { passwordRules } from "./password";
import { Brand, ThemeSwitch } from "./Theme";

export type PendingGoogle = { pending: true; email: string; existing: boolean };

export async function connectGoogle() {
    const params = new URLSearchParams(location.search);
    history.replaceState(null, "", "/");
    const code = params.get("code");
    const state = params.get("state");
    if (!code || !state) throw new Error(t("Anulowano logowanie przez Google."));
    try {
        return await api<Account | PendingGoogle>("/api/auth/google/finish", { code, state });
    } catch (error) {
        if (error instanceof ApiError && error.status === 428) {
            throw new Error(t("Najpierw zarejestruj ten adres kodem e-mail. Potem połącz konto z Google."));
        }
        throw new Error(t("Nie udało się potwierdzić logowania Google. Zacznij jeszcze raz."));
    }
}

export function GoogleButton({ disabled }: { disabled: boolean }) {
    const [active, setActive] = useState(false);
    const [error, setError] = useState("");
    const [waiting, setWaiting] = useState(false);
    useEffect(() => {
        api<{ enabled: boolean }>("/api/auth/google/config").then(result => setActive(result.enabled)).catch(() => setActive(false));
    }, []);

    async function start() {
        setWaiting(true);
        setError("");
        try {
            const result = await api<{ url: string }>("/api/auth/google/start", {});
            location.assign(result.url);
        } catch (error) {
            setWaiting(false);
            setError(message(error));
        }
    }

    return active ? <>
        <button className="outline wide" disabled={disabled || waiting} onClick={start}>{t("Kontynuuj z Google")}</button>
        {error && <small role="alert">{error}</small>}
    </> : null;
}

export function GoogleSetup({ proof, enter, back }: {
    proof: PendingGoogle;
    enter: (account: Account) => void;
    back: () => void;
}) {
    usePage(proof.existing ? "callback" : "register");
    const [terms, setTerms] = useState(false);
    const [nickname, setNickname] = useState("");
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const check = useAvailability("nickname", nickname, !proof.existing);
    const missing = passwordRules(password).filter(rule => !rule.met).map(rule => rule.label);
    const invalid = !proof.existing && (!terms || !check.ready || missing.length || password !== confirmation);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy || invalid) return;
        setBusy(true);
        setError("");
        try {
            enter(await api<Account>("/api/auth/google/link", { nickname, password, confirmation, termsVersion: version }));
        } catch (error) {
            setError(error instanceof ApiError && error.status === 403 ? t("Obecne hasło jest nieprawidłowe.") :
                error instanceof ApiError && error.status === 410 ? t("Sesja Google wygasła. Zacznij jeszcze raz.") : message(error));
        } finally {
            setBusy(false);
        }
    }

    return <main className="login">
        <section className="signin">
            <div className="row"><Brand /><ThemeSwitch /></div>
            <h1>{proof.existing ? t("Połącz konto z Google") : t("Dokończ rejestrację")}</h1>
            <p>{proof.email}</p>
            <p>{proof.existing ? t("Przy pierwszym połączeniu wpisz swoje hasło do Fitness-Tech.") :
                t("Wybierz nick i ustaw hasło do Fitness-Tech. Następnym razem wystarczy Google.")}</p>
            <Policies />
            <form onSubmit={submit}>
                {!proof.existing && <div>
                    <Nickname value={nickname} change={setNickname} unavailable={check.invalid} />
                    <Availability field="nickname" status={check.status} />
                </div>}
                <label>{t("Hasło do Fitness-Tech")}<input required type="password" maxLength={72} value={password}
                    autoComplete={proof.existing ? "current-password" : "new-password"} onChange={event => setPassword(event.target.value)} /></label>
                {new TextEncoder().encode(password).length > 72 && <small>{t("Skróć hasło do 72 bajtów UTF-8.")}</small>}
                {!proof.existing && <>
                    {!!missing.length && <small>{t("Hasło musi zawierać")} {missing.join(", ")}.</small>}
                    <label>{t("Powtórz hasło")}<input type="password" required value={confirmation} autoComplete="new-password"
                        onChange={event => setConfirmation(event.target.value)} /></label>
                    <Terms checked={terms} change={setTerms} />
                    {confirmation && password !== confirmation && <small>{t("Hasła różnią się od siebie.")}</small>}
                </>}
                {error && <div role="alert">{error}</div>}
                <button className="primary" disabled={busy || !!invalid || new TextEncoder().encode(password).length > 72}>
                    {proof.existing ? t("Połącz i zaloguj") : t("Utwórz konto")}
                </button>
                <button type="button" className="link" disabled={busy} onClick={back}>{t("Anuluj")}</button>
            </form>
        </section>
    </main>;
}
