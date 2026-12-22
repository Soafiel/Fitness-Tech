import { t } from "./i18n";
import { FormEvent, useEffect, useState } from "react";
import { api, message, SessionExpired } from "./api";
import { passwordRules } from "./password";
import { Brand, ThemeSwitch } from "./Theme";
import { Policies } from "./Policies";

export function Recovery({ initial, back }: { initial: string; back: (saved: boolean) => void }) {
    const [email, setEmail] = useState(initial);
    const [sent, setSent] = useState(false);
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [code, setCode] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const missing = passwordRules(password).filter(item => !item.met).map(item => item.label);
    const tooLong = new TextEncoder().encode(password).length > 72;
    const invalid = sent && (code.length !== 8 || !!missing.length || password !== confirmation || tooLong);

    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy || invalid) return;
        setBusy(true);
        setError("");
        try {
            if (sent) {
                await api("/api/auth/reset", { email, code, password, confirmation });
                back(true);
            } else {
                await api("/api/auth/forgot", { email });
                setSent(true);
            }
        } catch (error) {
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    return <main className="login">
        <section className="signin">
            <div className="row"><Brand /><ThemeSwitch /></div>
            <h1>{t("Odzyskaj dostęp")}</h1>
            <form onSubmit={submit}>
                <label>{t("Adres e-mail")}<input type="email" autoComplete="email" required maxLength={254}
                    readOnly={sent} value={email} onChange={event => setEmail(event.target.value)} /></label>
                {sent && <>
                    <p>{t("Jeśli konto jest aktywne, wyślemy Ci kod. Masz 15 minut i 5 prób. O kolejny kod możesz poprosić po minucie.")}</p>
                    <label>{t("Kod odzyskiwania")}<input inputMode="numeric" autoComplete="one-time-code" value={code}
                        onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))} required /></label>
                    <label>{t("Nowe hasło")}<input type="password" autoComplete="new-password" value={password}
                        onChange={event => setPassword(event.target.value)} required /></label>
                    {tooLong ? <small>{t("Maksymalnie 72 bajty UTF-8.")}</small> : !!missing.length && <small>{t("Hasło musi zawierać")} {missing.join(", ")}.</small>}
                    <label>{t("Powtórz nowe hasło")}<input type="password" autoComplete="new-password" value={confirmation}
                        onChange={event => setConfirmation(event.target.value)} required /></label>
                    {confirmation && password !== confirmation && <small>{t("Hasła różnią się od siebie.")}</small>}
                </>}
                {error && <div role="alert">{error}</div>}
                <button className="primary" disabled={busy || invalid}>{sent ? t("Ustaw nowe hasło") : t("Wyślij kod odzyskiwania")}</button>
                {sent && <button className="link" type="button" disabled={busy} onClick={() => {
                    setCode("");
                    setError("");
                    setSent(false);
                }}>{t("Zmień adres lub poproś ponownie")}</button>}
                <button className="link" type="button" disabled={busy} onClick={() => back(false)}>{t("Wróć do logowania")}</button>
            </form>
            <Policies />
        </section>
    </main>;
}

type AccessProps = { exit: (notice: string) => void };

export function Removal({ exit }: AccessProps) {
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function remove(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy || !confirm(t("Trwale usunąć konto i cały dziennik? Tej operacji nie można cofnąć."))) return;
        setBusy(true);
        try {
            await api("/api/auth/delete", Object.fromEntries(new FormData(event.currentTarget)));
            exit(t("Konto zostało usunięte."));
        } catch (error) {
            if (error instanceof SessionExpired) return exit(error.message);
            setError(message(error));
            setBusy(false);
        }
    }

    return <section>
        <h2>{t("Usuń konto")}</h2>
        <p>{t("Stracisz dostęp do planów, treningów, posiłków, pomiarów i ustawień. Wcześniej możesz pobrać raporty w zakładce Postępy.")}</p>
        <form onSubmit={remove}>
            <label>{t("Obecne hasło")}<input type="password" autoComplete="current-password" name="password" required /></label>
            <label>{t("Wpisz USUŃ")}<input name="confirmation" pattern="USUŃ" autoComplete="off" required /></label>
            {error && <div role="alert">{error}</div>}
            <button className="primary" disabled={busy}>{t("Usuń konto na stałe")}</button>
        </form>
    </section>;
}

type User = { id: number; nickname: string | null; blocked: boolean; admin: boolean };

export function Admin({ exit }: AccessProps) {
    const [users, setUsers] = useState<User[]>([]);
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    function fail(error: unknown) {
        if (error instanceof SessionExpired) return exit(error.message);
        setError(message(error));
    }

    useEffect(() => {
        api<User[]>("/api/admin/users").then(setUsers).catch(fail);
    }, []);

    async function toggle(user: User) {
        if (!confirm((user.blocked ? t("Odblokować") : t("Zablokować")) + t(" konto nr ") + user.id + "?")) return;
        setBusy(true);
        setError("");
        try {
            const updated = await api<User>("/api/admin/users/" + user.id, { blocked: !user.blocked });
            setUsers(items => items.map(item => item.id === user.id ? updated : item));
        } catch (error) {
            fail(error);
        } finally {
            setBusy(false);
        }
    }

    return <section>
        <h2>{t("Użytkownicy (")}{users.length})</h2>
        <label>{t("Szukaj po nicku lub numerze")}<input value={query} onChange={event => setQuery(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        {users.filter(user => (user.id + " " + (user.nickname ?? "")).toLowerCase().includes(query.toLowerCase()))
            .map(user => <div key={user.id} className="row">
                <div><b>{user.nickname || t("Bez nicku")}</b><small>#{user.id} · {user.admin ? t("Administrator") : user.blocked ? t("Zablokowane") : t("Aktywne")}</small></div>
                {!user.admin && <button className="outline" disabled={busy} onClick={() => toggle(user)}>{user.blocked ? t("Odblokuj") : t("Zablokuj")}</button>}
            </div>)}
    </section>;
}
