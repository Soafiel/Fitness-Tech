import { t } from "./i18n";
import { DataControls } from "./Privacy";
import { Admin, Removal } from "./Access";
import { FormEvent, useEffect, useState } from "react";
import { api, message, SessionExpired, ApiError } from "./api";
import { validNickname } from "./nickname";
import { Calories } from "./Calculators";
import { passwordRules } from "./password";
import { Journal } from "./useDiary";

export type Account = { email: string; nickname: string; role?: string; workoutKey?: string; terms?: string; consent?: string; demo?: boolean };

export function Nickname({ value, change, unavailable }: {
    value: string;
    change: (value: string) => void;
    unavailable?: boolean;
}) {
    const invalid = !!unavailable || (!!value && !validNickname(value));

    return <div>
        <label>{t("Nick")}
            <input name="nickname" autoComplete="nickname" placeholder={t("np. Marek_92")} required minLength={3}
                maxLength={20} autoCapitalize="none" spellCheck={false} value={value}
                onChange={event => change(event.target.value)} aria-invalid={invalid} aria-describedby={unavailable === undefined ? "nickname-rules" : "nickname-rules nickname-availability"} />
        </label>
        <small id="nickname-rules">{t("3–20 znaków. Zacznij od litery. Między literami i cyframi możesz wstawić pojedynczą kropkę lub podkreślenie.")}</small>
    </div>;
}

type AccountProps = {
    account: Account;
    update: (account: Account) => void;
    journal: Journal;
    exit: (notice: string) => void;
};

type Pending = { challenge: string; proposed: string; retryAfter: number };

function NicknameForm({ account, update, exit }: Omit<AccountProps, "journal">) {
    const [nickname, setNickname] = useState(account.nickname);
    const [pending, setPending] = useState<Pending>();
    const [code, setCode] = useState("");
    const [retry, setRetry] = useState(0);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    function handle(error: unknown) {
        if (error instanceof SessionExpired) return exit(error.message);
        if (error instanceof ApiError && (error.status === 410 || error.status === 422)) {
            setPending(undefined);
            setCode("");
        }
        setError(message(error));
    }

    function showRequest(request: Pending) {
        setPending(request);
        setNickname(request.proposed);
        setCode("");
        setRetry(request.retryAfter);
    }

    useEffect(() => {
        let active = true;
        api<Pending | undefined>("/api/auth/nickname/pending")
            .then(request => { if (active && request) showRequest(request); })
            .catch(error => { if (active) handle(error); })
            .finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (retry <= 0) return;
        const timer = setTimeout(() => setRetry(retry - 1), 1000);
        return () => clearTimeout(timer);
    }, [retry]);

    async function send() {
        if (busy || retry || !validNickname(nickname) || nickname === account.nickname) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const result = await api<Pending>("/api/auth/nickname", { nickname });
            if (pending) setNotice(t("Wysłaliśmy nowy kod. Poprzedni stracił ważność."));
            showRequest(result);
        } catch (error) {
            handle(error);
        } finally {
            setBusy(false);
        }
    }

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!pending) return send();
        if (busy || code.length !== 6) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const result = await api<{ nickname: string }>("/api/auth/nickname/confirm", { challenge: pending.challenge, code });
            update({ ...account, nickname: result.nickname });
            setPending(undefined);
            setCode("");
            setRetry(0);
            setNotice(t("Nick zmieniony na ") + result.nickname + ".");
        } catch (error) {
            handle(error);
        } finally {
            setBusy(false);
        }
    }

    return <section>
        <h2>{pending ? t("Potwierdź zmianę nicku") : t("Zmiana nicku")}</h2>
        <form onSubmit={submit}>
            {pending ? <>
                <p>{t("Wpisz kod wysłany na")} <b>{account.email}</b>{t(", aby zmienić nick na")} <b>{pending.proposed}</b>.</p>
                <label>{t("Kod z wiadomości")}
                    <input className="code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus
                        required minLength={6} placeholder="000000" value={code}
                        onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
                </label>
                <small>{t("Kod jest ważny 15 minut. Masz 5 prób.")}</small>
            </> : <>
                <Nickname value={nickname} change={value => { setNickname(value); setError(""); setNotice(""); }} />
                <p>{t("Wyślemy kod na")} <b>{account.email}</b>. {t("Nick zmieni się po potwierdzeniu.")}</p>
            </>}
            {error && <div role="alert">{error}</div>}
            {notice && <small role="status">{notice}</small>}
            {pending ? <>
                <button className="primary" disabled={busy || code.length !== 6}>{t("Potwierdź zmianę nicku")}</button>
                <button type="button" className="outline" disabled={busy || retry > 0} onClick={send}>
                    {retry ? t("Wyślij ponownie za ") + retry + " s" : t("Wyślij nowy kod")}
                </button>
                <button type="button" className="link" disabled={busy} onClick={() => {
                    setPending(undefined);
                    setCode("");
                    setError("");
                    setNotice("");
                }}>{t("Popraw nick")}</button>
            </> : <button className="primary" disabled={busy || !!retry || !validNickname(nickname) || nickname === account.nickname}>
                {retry ? t("Wyślij kod za ") + retry + " s" : t("Wyślij kod na e-mail")}
            </button>}
        </form>
    </section>;
}

function PasswordForm({ email, exit }: { email: string; exit: AccountProps["exit"] }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [saved, setSaved] = useState(false);
    const missing = passwordRules(next).filter(rule => !rule.met).map(rule => rule.label);
    const tooLong = new TextEncoder().encode(next).length > 72;
    const valid = current && next !== current && next === confirmation && !tooLong && !missing.length;

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        setError("");
        try {
            await api("/api/auth/password", { currentPassword: current, newPassword: next, confirmation });
            setCurrent("");
            setNext("");
            setConfirmation("");
            setSaved(true);
        } catch (error) {
            if (error instanceof SessionExpired) return exit(error.message);
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    return <section>
        <h2>{t("Zmiana hasła")}</h2>
        <form onSubmit={submit} onChange={() => { setError(""); setSaved(false); }}>
            <input type="hidden" name="username" autoComplete="username" value={email} />
            <label>{t("Obecne hasło")}<input type="password" autoComplete="current-password" required value={current}
                onChange={event => setCurrent(event.target.value)} /></label>
            <div>
                <label>{t("Nowe hasło")}<input type="password" autoComplete="new-password" required value={next}
                    onChange={event => setNext(event.target.value)} aria-describedby="new-rules" /></label>
                <small id="new-rules" aria-live="polite">
                    {tooLong ? t("Skróć hasło do 72 bajtów UTF-8.") : next && current === next ? t("Wybierz inne hasło niż obecne.") :
                        missing.length ? t("Hasło musi zawierać ") + missing.join(", ") + "." : t("Hasło spełnia wszystkie wymagania.")}
                </small>
            </div>
            <div>
                <label>{t("Powtórz nowe hasło")}<input type="password" autoComplete="new-password" required value={confirmation}
                    onChange={event => setConfirmation(event.target.value)} aria-invalid={!!confirmation && confirmation !== next} /></label>
                {confirmation && confirmation !== next && <small>{t("Hasła różnią się od siebie.")}</small>}
            </div>
            <small>{t("Pozostaniesz na tym urządzeniu. Zmiana hasła zakończy pozostałe sesje i unieważni kod zmiany nicku.")}</small>
            {error && <div role="alert">{error}</div>}
            {saved && <small role="status">{t("Hasło zostało zmienione.")}</small>}
            <button className="primary" disabled={busy || !valid}>{t("Zapisz nowe hasło")}</button>
        </form>
    </section>;
}

export function Profile({ account, journal, update, exit }: AccountProps) {
    const [tab, setTab] = useState("Profil");
    return <div className="stack account-view">
        <div className="row profile-menu">
            <div className="columns tools account-tabs">
                {["Profil", "Zmień nick", "Zmień hasło", "Twoje dane", "Usuń konto", ...(account.role === "admin" ? ["Administracja"] : [])].map(item => <button key={item}
                    aria-pressed={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}
            </div>
            <div className="identity"><b>{account.nickname || t("Konto")}</b><small>{account.email}</small></div>
        </div>
        {tab === "Administracja" ? <Admin exit={exit} /> : tab === "Profil" ? <Calories journal={journal} profile /> :
            <div className="security">
                {tab === "Twoje dane" ? <DataControls exit={exit} /> : tab === "Usuń konto" ? <Removal exit={exit} /> : tab === "Zmień nick" ? <NicknameForm account={account} update={update} exit={exit} /> :
                    <PasswordForm email={account.email} exit={exit} />}
            </div>}
    </div>;
}
