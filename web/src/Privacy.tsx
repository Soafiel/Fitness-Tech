import { FormEvent, useState } from "react";
import { api, message } from "./api";
import { t } from "./i18n";
import { usePage } from "./site";
import { logout } from "./session";
import { Policies, version } from "./Policies";
import { Brand, ThemeSwitch } from "./Theme";
import { Removal } from "./Access";
import type { Account } from "./Profile";

export function Terms({ checked, change }: { checked: boolean; change: (value: boolean) => void }) {
    return <label className="consent">
        <input type="checkbox" required checked={checked} onChange={event => change(event.target.checked)} />
        {t("Akceptuję regulamin Fitness-Tech.")}
    </label>;
}

export function DataControls({ exit }: { exit: (notice: string) => void }) {
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function withdraw(event: FormEvent) {
        event.preventDefault();
        if (busy || !confirm(t("Usunąć dziennik i wylogować wszystkie urządzenia? Konto pozostanie aktywne."))) return;
        setBusy(true);
        try {
            await api("/api/privacy/withdraw", { password, erase: true });
            exit(t("Zgoda wycofana. Dziennik usunięty, konto pozostało aktywne."));
        } catch (error) {
            setError(message(error));
            setBusy(false);
        }
    }

    return <section className="stack">
        <h2>{t("Twoje dane")}</h2>
        <p>{t("Plik zawiera dane konta i wpisy. Zachowaj go w bezpiecznym miejscu.")}</p>
        <a className="export-data" href="/api/privacy/export" download="Fitness-Tech.json">{t("Pobierz moje dane (JSON)")}</a>
        <details>
            <summary>{t("Wycofaj zgodę i usuń dziennik")}</summary>
            <p>{t("Trwale usuniemy wpisy, plany, pomiary, cele, ulubione i przepisy. Wcześniej możesz pobrać kopię.")}</p>
            <form onSubmit={withdraw}>
                <label>{t("Obecne hasło")}<input type="password" autoComplete="current-password" maxLength={72}
                    required value={password} onChange={event => setPassword(event.target.value)} /></label>
                {error && <p role="alert">{error}</p>}
                <button className="outline" disabled={busy}>{t("Potwierdź wycofanie zgody")}</button>
            </form>
        </details>
    </section>;
}

export function Consent({ account, update, exit, registered, guest }: {
    guest?: { batchId: string; workoutKey?: string };
    registered: boolean;
    account: Account;
    update: (value: Account) => void;
    exit: (notice: string) => void;
}) {
    usePage(registered ? "thanks" : "consent");
    const [terms, setTerms] = useState(account.terms === version);
    const [health, setHealth] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function proceed(save: boolean) {
        setBusy(true);
        try {
            if (save) {
                const result = await api<{ batchId: string } | undefined>("/api/privacy/accept", { version, health, guest });
                if (guest && result?.batchId !== guest.batchId) throw new Error(t("Serwer nie potwierdził zapisu. Spróbuj ponownie."));
                update({ ...account, consent: version, terms: version });
            } else {
                exit(await logout());
            }
        } catch (error) {
            setError(message(error));
            setBusy(false);
        }
    }

    return <main className="login">
        <section className="signin">
            {!guest && <div className="row"><Brand /><ThemeSwitch /></div>}
            <h1>{registered ? t("Dziękujemy za rejestrację") : t("Prywatność dziennika")}</h1>
            {guest && <p>{t("Po wyrażeniu zgody zapiszemy wpisy gościa na tym koncie.")} <b>{account.nickname || account.email}</b></p>}
            {registered && <p role="status">{t("Konto jest gotowe. Zdecyduj, czy chcesz zapisywać dane w dzienniku.")}</p>}
            <p>{t("Sam wybierasz, co wpisujesz. Bez zgody możesz wylogować się i korzystać jako gość. Dane istniejącego konta pozostaną do usunięcia.")}</p>
            <Policies />
            <form onSubmit={event => { event.preventDefault(); void proceed(true); }}>
                {account.terms !== version && <Terms checked={terms} change={setTerms} />}
                <label className="consent">
                    <input type="checkbox" required checked={health} onChange={event => setHealth(event.target.checked)} />
                    {t("Wyraźnie zgadzam się na zapis i analizę moich danych o zdrowiu, pomiarach, diecie i treningach w celu prowadzenia dziennika i obliczania sugestii. Mogę wycofać zgodę w ustawieniach konta.")}
                </label>
                {error && <p role="alert">{error}</p>}
                <button className="primary" disabled={!terms || !health || busy}>{guest ? t("Zapisz wpisy i otwórz dziennik") : t("Otwórz dziennik")}</button>
                <button type="button" className="outline" disabled={busy} onClick={() => proceed(false)}>{guest ? t("Wróć do trybu gościa") : t("Wyloguj bez zgody")}</button>
            </form>
            <details>
                <summary>{t("Zarządzaj kontem bez zgody")}</summary>
                <DataControls exit={exit} />
                <Removal exit={exit} />
            </details>
        </section>
    </main>;
}
