import { usePage } from "./site";
import { t } from "./i18n";
import { Policies, version } from "./Policies";
import { Terms } from "./Privacy";
import { GoogleButton } from "./Google";
import { Recovery } from "./Access";
import { useState, FormEvent } from "react";
import { api, message } from "./api";
import { Brand, ThemeSwitch } from "./Theme";
import { Account, Nickname } from "./Profile";
import { Availability, useAvailability } from "./Availability";
import { Challenge, Verify } from "./Verify";
import { passwordRules } from "./password";

export function Login({ enter, notice, back }: {
    enter: (account: Account, registered?: boolean) => void;
    notice: string;
    back?: () => void;
}) {
    const [terms, setTerms] = useState(false);
    const [recovery, setRecovery] = useState(false);
    const [saved, setSaved] = useState(false);
    const [email, setEmail] = useState("");
    const [nickname, setNickname] = useState("");
    const [registration, setRegistration] = useState<Challenge>();
    const [register, toggle] = useState(!!back);
    const [error, setError] = useState(notice);
    const [busy, setBusy] = useState(false);
    const [visible, setVisible] = useState(false);
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const rules = passwordRules(password);
    const tooLong = new TextEncoder().encode(password).length > 72;
    const mismatch = confirmation !== password;
    const missing = rules.filter(rule => !rule.met).map(rule => rule.label);
    const checking = register && !registration;
    const nickCheck = useAvailability("nickname", nickname, checking);
    const emailCheck = useAvailability("email", email, checking);
    const invalid = register && (!terms || !nickCheck.ready || !emailCheck.ready || tooLong || mismatch || missing.length > 0);
    usePage(recovery ? "recovery" : registration ? "verify" : register ? "register" : "home");
    const action = register ? t("Wyślij kod na e-mail") : t("Zaloguj się");

    function switchMode() {
        if (!register && !email.includes("@")) setEmail("");
        toggle(!register);
        setTerms(false);
        setError("");
        setVisible(false);
        setPassword("");
        setConfirmation("");
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (invalid || busy) return;
        setError("");
        setBusy(true);
        try {
            if (register) {
                const result = await api<Pick<Challenge, "challenge">>("/api/auth/register", {
                    email, password, nickname, termsVersion: version
                });
                setRegistration({ ...result, email });
                setPassword("");
                setConfirmation("");
                setVisible(false);
            } else {
                enter(await api<Account>("/api/auth/login", { login: email.trim(), password }));
            }
        } catch (error) {
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    if (recovery) return <Recovery initial={email.includes("@") ? email : ""} back={done => {
        setRecovery(false);
        setPassword("");
        setVisible(false);
        setError("");
        setSaved(done);
    }} />;

    if (registration && back) return <section className="signin">
        <Verify registration={registration} enter={value => enter(value, true)} back={() => setRegistration(undefined)} />
    </section>;

    if (registration) return <main className="login">
        <section className="signin">
            <div className="row"><Brand /><ThemeSwitch /></div>
            <Verify registration={registration} enter={value => enter(value, true)} back={() => setRegistration(undefined)} />
            <Policies />
        </section>
    </main>;

    const panel = <section className="signin">
        <h1>{register ? t("Utwórz konto") : t("Zaloguj się")}</h1>
        {back ? <p>{t("Po potwierdzeniu e-maila i wyrażeniu zgody przeniesiemy wszystkie wpisy gościa na nowe konto. Bieżący trening zapiszemy z czasem z chwili otwarcia tego okna.")}</p> :
            <p>{register ? t("Masz już konto?") : t("Nie masz konta?")} <button className="link" disabled={busy} onClick={switchMode}>{register ? t("Zaloguj się") : t("Zarejestruj się")}</button></p>}
        {saved && !register && <p role="status">{t("Hasło zmienione. Zaloguj się ponownie.")}</p>}
        {register && <Policies registration />}
        <form onSubmit={submit}>
            {register && <div>
                <Nickname value={nickname} unavailable={nickCheck.invalid} change={value => {
                    setNickname(value);
                    setError("");
                }} />
                <Availability field="nickname" status={nickCheck.status} />
            </div>}
            <div>
                <label>{register ? t("Adres e-mail") : t("E-mail lub nick")}
                    <input name={register ? "email" : "login"} type={register ? "email" : "text"}
                        autoCapitalize="none" spellCheck={false} autoComplete={register ? "email" : "username"} value={email} aria-invalid={emailCheck.invalid}
                        aria-describedby={register ? "email-availability" : undefined}
                        onChange={event => { setEmail(event.target.value); setError(""); }}
                        placeholder={register ? t("np. jan@example.com") : t("np. Jan_92")} required maxLength={254} />
                </label>
                {register && <Availability field="email" status={emailCheck.status} />}
            </div>
            <div>
                <div className="row password-label">
                    <label htmlFor="password">{t("Hasło")}</label>
                    {!register && <button type="button" className="link" disabled={busy} onClick={() => setRecovery(true)}>{t("Nie pamiętam hasła")}</button>}
                </div>
                <div className="secret">
                    <input id="password" name="password" type={visible ? "text" : "password"}
                        autoComplete={register ? "new-password" : "current-password"} required
                        value={password} onChange={event => setPassword(event.target.value)}
                        aria-describedby={register ? "rules" : undefined} placeholder={register ? t("Ustaw hasło") : t("Wpisz hasło")} />
                    <button className="link" type="button" onClick={() => setVisible(!visible)} aria-label={visible ? t("Ukryj hasło") : t("Pokaż hasło")}>
                        {visible ? t("Ukryj") : t("Pokaż")}
                    </button>
                </div>
                {register && <small id="rules" aria-live="polite">
                    {tooLong ? t("Skróć hasło do 72 bajtów UTF-8.") : !missing.length ? t("Hasło spełnia wszystkie wymagania.") :
                        t("Hasło musi zawierać ") + missing.join(", ") + "."}
                </small>}
            </div>
            {register && <div>
                <label htmlFor="confirmation">{t("Powtórz hasło")}</label>
                <input type="password" id="confirmation" name="confirmation" autoComplete="new-password"
                    required value={confirmation} onChange={event => setConfirmation(event.target.value)}
                    aria-invalid={!!confirmation && mismatch} aria-describedby="match" />
                <small id="match" aria-live="polite">{confirmation && mismatch && t("Hasła różnią się od siebie.")}</small>
            </div>}
            {register && <Terms checked={terms} change={setTerms} />}
            {error && <div role="alert">{error}</div>}
            <div className="access-action">
                <button className="primary wide" disabled={busy || invalid} aria-busy={busy}>
                    {busy ? register ? t("Wysyłanie kodu…") : t("Logowanie…") : action}
                </button>
            </div>
        </form>
        {back ? <button className="link" disabled={busy} onClick={back}>{t("Wróć do trybu gościa")}</button> : <>
            <GoogleButton disabled={busy} />
            <div className="or">{t("lub")}</div>
            <button className="outline wide" disabled={busy} onClick={() => enter({ email: "", nickname: "" })}>{t("Zacznij bez konta")}</button>
            <small className="center">{t("Wpisy gościa znikną po wyjściu lub odświeżeniu strony.")}</small>
            <button type="button" className="link demo-link" disabled={busy}
                onClick={() => enter({ email: "", nickname: "", demo: true })}>{t("Zobacz demo z przykładowymi danymi")}</button>
        </>}
    </section>;
    if (back) return panel;

    return <main className="welcome">
        <div className="masthead">
            <div className="row">
                <Brand />
                <span>{t("Dziennik treningów i diety")}</span>
            </div>
            <ThemeSwitch />
        </div>
        <div className="access">
            {panel}
        </div>
        {!register && <Policies banner />}
    </main>;
}
