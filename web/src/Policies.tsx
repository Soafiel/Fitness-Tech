import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Brand, ThemeSwitch } from "./Theme";
import { allowed, offline, preferences } from "./device";
import { setAnalytics, useAnalytics, usePage } from "./site";
import { documentPaths, t, useLanguage } from "./i18n";

export const version = "2026-12-19";

const documents = {
    pl: [
        [
            "Polityka prywatności",
            "Do obsługi konta przetwarzamy e-mail, nick, skrót hasła, sesję, a po połączeniu Google także identyfikator konta. Podanie danych konta jest potrzebne do wykonania umowy (art. 6 ust. 1 lit. b RODO). Dostępność nicku można sprawdzić. W trybie lokalnym możliwe jest też sprawdzanie zajętości e-maila.",
            "Dane profilu, posiłki, cele, pomiary, aktywność i plany są dobrowolne. Zapis i obliczenia dziennika, także dotyczące zdrowia, opieramy na wyraźnej zgodzie (art. 6 ust. 1 lit. a oraz art. 9 ust. 2 lit. a RODO). Sugestie mają charakter informacyjny. Nie podejmujemy automatycznych decyzji wywołujących skutki prawne.",
            "Wpisy gościa pozostają w pamięci do wyjścia, odświeżenia strony lub restartu aplikacji. Jeśli wybierzesz rejestrację z trybu gościa, po potwierdzeniu e-maila i wyrażeniu zgody zapiszemy wpisy na nowym koncie. Opcjonalna analiza siły przesyła do naszego serwera daty i parametry serii bez nazwy ćwiczenia i e-maila. Jeśli brakuje produktu w katalogu, serwer wysyła kod do Open Food Facts.",
            "W celu zapobiegania nadużyciom ograniczamy ruch według adresu IP, konta i skrótu adresu odbiorcy (art. 6 ust. 1 lit. f RODO). Liczniki dobowe usuwamy po 48 godzinach od początku doby UTC przy najbliższym sprzątaniu co godzinę. Zbiorczy licznik AI nie identyfikuje użytkowników.",
            "Wpisy przechowujemy do ich usunięcia, wycofania zgody lub zamknięcia konta. Kody wygasają po 15 minutach, usuwamy je przy najbliższym sprzątaniu co 5 minut. Wykonane kopie zapasowe mogą zachować starsze dane. O zasady retencji kopii zapytaj operatora.",
            "Zależnie od funkcji z danych korzystają dostawcy hostingu, Gmail SMTP oraz Google przy logowaniu. W wersji publicznej CAPTCHA używa Cloudflare Turnstile po uruchomieniu weryfikacji. Dostawca otrzymuje dane sieciowe i przeglądarki. Usługi zewnętrzne mogą wiązać się z transferem poza EOG. Informacje o zabezpieczeniach i kopie dokumentów udostępnia operator.",
            "W aplikacji mobilnej opcjonalnie odczytujemy liczbę kroków z dzisiaj i na życzenie z bieżącego tygodnia z Apple Health lub Health Connect, a w Expo Go na iPhonie z krokomierza telefonu. Odczyty zostają na urządzeniu. Ręczne wpisy kroków, wagi i czasu można zapisać na koncie. Widżet po włączeniu pokazuje serie, wodę i dostępne kroki. Stoper może być widoczny na zablokowanym ekranie. Po włączeniu biometrii telefon zabezpiecza identyfikator sesji. Odcisku palca i skanu twarzy nie otrzymujemy.",
            "Powiadomienia o przerwach i przypomnienia są lokalne. Po włączeniu powiadomień o zmianach kalendarza serwer wiąże token urządzenia z sesją do wylogowania lub jej wygaśnięcia. Przy dostawie komunikatu bez treści treningu uczestniczą Expo i dostawca systemu Apple lub Google. Funkcje możesz wyłączyć w aplikacji, a dostęp do kroków cofnąć w systemie.",
            "Skan AI jest opcjonalny. Tylko po odrębnej zgodzie wysyłamy przetworzone zdjęcie do OpenAI. Nie zapisujemy zdjęcia w dzienniku. Dostawca może zachować dane w logach bezpieczeństwa standardowo do 30 dni, z wyjątkami. Do dziennika trafia dopiero zatwierdzony wynik.",
            "W koncie możesz pobrać dane, poprawić wpisy, wycofać zgodę lub usunąć konto. Wycofanie nie podważa zgodności wcześniejszego przetwarzania. W sprawie dostępu, sprostowania, usunięcia, ograniczenia, przeniesienia lub sprzeciwu skontaktuj się z administratorem. Możesz wnieść skargę do Prezesa UODO."
        ],
        [
            "Regulamin",
            "Fitness-Tech to bezpłatny dziennik treningów i żywienia. Nie ma płatności, abonamentów ani okresów próbnych. Korzystanie wymaga aktualnej przeglądarki z JavaScript. Konto, analiza i usługi zewnętrzne wymagają internetu. Aparat i powiadomienia wymagają obsługi przez urządzenie i Twojego pozwolenia.",
            "Umowa o konto zostaje zawarta po akceptacji regulaminu i ukończeniu rejestracji kodem lub przez Google. Przed rejestracją możesz pobrać ten tekst. Możesz zakończyć korzystanie w dowolnym momencie, a konto usunąć w ustawieniach. Tryb gościa kończy się przy wyjściu lub odświeżeniu.",
            "Chroń hasło i kody. Nie podawaj cudzych danych ani nie przesyłaj bezprawnych treści. Nie automatyzuj masowych żądań. Operator może ograniczyć ruch i zablokować konto w razie nadużycia. Funkcje zależne od dostawców i dostępnego limitu mogą być czasowo niedostępne.",
            "Kalkulatory, propozycje treningowe i wyniki AI to szacunki obarczone błędem. Nie zastępują diagnozy ani indywidualnej porady. Nie przesyłaj wizerunków osób, dokumentów ani danych osób trzecich. Sprawdź wartości przed zapisaniem.",
            "Reklamacje i odwołania od blokady wyślij na adres operatora. Podaj opis problemu, datę i adres do odpowiedzi. Nie dołączaj hasła ani kodów. Odpowiedź otrzymasz e-mailem w ciągu 14 dni. Regulamin nie ogranicza praw przyznanych przez obowiązujące przepisy."
        ],
        [
            "Cookies i pamięć urządzenia",
            "Sesyjny plik JSESSIONID służy do logowania i CAPTCHA. Sesja konta wygasa po 12 godzinach bezczynności. Sesja przed logowaniem trwa do 10 minut bez aktywności. Podczas treningu zalogowanego użytkownika karta przechowuje robocze dane i stoper w sessionStorage do zakończenia, wylogowania lub zamknięcia karty.",
            "Nie wyświetlamy reklam. Domyślnie wszystkie opcje są wyłączone. W localStorage zapisujemy wybrane ustawienia i decyzję o statystykach. W razie przerwanego wylogowania przechowuje też znacznik ponowienia bez danych konta. Tryb offline pobiera interfejs oraz publiczny katalog, bez danych konta. Możesz zmienić decyzję w każdej chwili. Zmiany dotyczą tej przeglądarki."
        ],
        [
            "Kontakt",
            "W sprawach dotyczących konta, danych lub działania aplikacji napisz do operatora. Opisz problem bez podawania hasła, kodów weryfikacyjnych ani danych zdrowotnych."
        ]
    ],
    en: [
        [
            "Privacy policy",
            "Account operations require email, nickname, password hash, session and, if linked, a Google account identifier (GDPR Art. 6(1)(b), performance of a contract). Nickname availability is public. Local mode may also reveal email availability.",
            "Profile, diet, goals, measurements, activity and plans are voluntary. Saving and analysing journal data, including health information, relies on explicit consent (GDPR Arts. 6(1)(a) and 9(2)(a)). Suggestions are informational. No automated decisions with legal effects are made.",
            "Guest entries remain in memory until you exit, refresh the page or restart the app. If you register from guest mode, we save your entries to the new account after email verification and your explicit consent. Optional strength analysis sends dates and set values to our server without exercise names or email. For missing products the server sends the barcode to Open Food Facts.",
            "To prevent abuse, limits use IP addresses, accounts and a hash of the recipient address (legitimate interests, GDPR Art. 6(1)(f)). Hourly cleanup removes daily counters older than 48 hours from the start of the UTC day. The cumulative AI counter is anonymous.",
            "Entries are retained until deletion, withdrawal or account closure. Codes expire in 15 minutes and are removed by the next five-minute cleanup. Existing backups may retain older data. Ask the operator about backup retention.",
            "Providers may include hosting, Gmail SMTP and Google sign-in. Public deployments use Cloudflare Turnstile after you start verification. It processes browser and network data. External services may involve transfers outside the EEA. Contact the operator for safeguards and copies.",
            "On mobile you may choose to read today's step count and, on request, steps from this week from Apple Health or Health Connect. Expo Go on iPhone uses the phone’s pedometer instead. Sensor readings stay on your device. You can save manual step counts, weight and minutes to your account. The optional widget shows sets, water and available steps. The timer may be visible on your lock screen. When enabled, biometrics protect the session identifier on your device. We never receive fingerprint or face data.",
            "Rest alerts and reminders are local. When calendar notifications are enabled, the server associates a device token with the session until sign-out or expiry. Expo and Apple or Google deliver a generic message without workout details. Disable these options in the app and revoke step access in your system settings.",
            "AI scans are optional. Only after separate consent do we send the processed image to OpenAI. The journal stores no photos. Provider security logs normally last up to 30 days, subject to exceptions. Only confirmed results enter the diary.",
            "Access and export your data, edit entries, withdraw consent or remove your account in settings. Withdrawal does not invalidate previous lawful processing. Contact the controller for access, correction, erasure, restriction, portability or objections. You can complain to the Polish data protection authority (UODO)."
        ],
        [
            "Terms of use",
            "Fitness-Tech is a free fitness and food diary with no payments, subscriptions or trials. Use a current browser with JavaScript. Account access, analysis and external services require internet. Camera and notifications require support and permission.",
            "The account agreement starts after accepting these terms and completing email or Google registration. Download this text before registering. Stop at any time and delete the account in settings. Guest sessions end on exit or refresh.",
            "Keep passwords and codes safe. Do not submit others’ data, unlawful material or bulk automated requests. The operator may throttle traffic or block abuse. Features may be unavailable due to providers or limits.",
            "Estimates, workout suggestions and AI results may be inaccurate. They cannot replace diagnosis or individual professional advice. Avoid faces, documents and personal data of others in photos. Check values before saving.",
            "To complain or appeal a block, email the operator with a description, date and reply address. Never include passwords or codes. Expect an email response within 14 days. Statutory rights remain unaffected."
        ],
        [
            "Cookies and device storage",
            "The JSESSIONID session cookie supports sign-in and CAPTCHA. Account sessions expire after 12 idle hours and pre-login sessions after 10 idle minutes. Signed-in workout drafts and timers use sessionStorage until completion, sign-out or closing the tab.",
            "We do not show ads. All options are off by default. Local storage holds your chosen settings and the decision about page view counts. An interrupted sign-out also leaves a retry flag without account details. Offline mode downloads the interface and public catalogue without account details. Change these options at any time for this browser."
        ],
        [
            "Contact",
            "Contact the operator about your account, data or app issues. Please leave out passwords, verification codes and health information."
        ]
    ]
};

function DeviceOptions() {
    const analytics = useAnalytics();
    const [settings, setSettings] = useState(allowed("settings"));
    const [cached, setCached] = useState(allowed("offline"));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function change(option: "settings" | "offline") {
        setBusy(true);
        setError("");
        try {
            if (option === "settings") preferences(!settings);
            else await offline(!cached);
        } catch {
            setError(t("Nie udało się zmienić ustawień. Sprawdź dostęp do pamięci i połączenie."));
        } finally {
            setSettings(allowed("settings"));
            setCached(allowed("offline"));
            setBusy(false);
        }
    }

    return <div className="stack">
        <label className="consent"><input type="checkbox" checked={settings} disabled={busy}
            onChange={() => change("settings")} />{t("Zapamiętuj język i motyw")}</label>
        <label className="consent"><input type="checkbox" checked={cached} disabled={busy}
            onChange={() => change("offline")} />{t("Pobierz aplikację do pracy offline")}</label>
        <label className="consent"><input type="checkbox" checked={analytics === "yes"} disabled={busy}
            onChange={event => {
                try {
                    setAnalytics(event.target.checked);
                    setError("");
                } catch {
                    setError(t("Nie udało się zmienić ustawień. Sprawdź dostęp do pamięci i połączenie."));
                }
            }} />{t("Zliczaj odsłony stron publicznych")}</label>
        {busy && <small role="status">{t("Zapisywanie…")}</small>}
        {error && <p role="alert">{error}</p>}
    </div>;
}

type Contact = { name: string; email: string; address: string; backups: string; transfers: string };

const privacyTopics = [
    "Dane konta", "Dane dziennika", "Tryb gościa", "Ochrona przed nadużyciami",
    "Okres przechowywania", "Usługi zewnętrzne", "Skanowanie zdjęć", "Twoje prawa", "Statystyki odwiedzin"
];

function DocumentBody({ index, standalone = false }: { index: number; standalone?: boolean }) {
    const language = useLanguage();
    const [title, ...paragraphs] = documents[language][index];
    const [info, setInfo] = useState<Contact | null>();
    const contact = info === undefined ? t("Pobieranie danych operatora…") :
        info === null ? t("Nie udało się pobrać danych operatora.") :
            info.name || info.address || info.email ? [info.name, info.address, info.email].filter(Boolean).join(" · ") :
                t("Brak danych operatora. W wersji lokalnej używaj danych testowych.");
    const parts = info ? [info.name, info.address].filter(Boolean) : [];
    if (index === 0 || index === 2) paragraphs.push(t("Za Twoją zgodą zliczamy odsłony pięciu publicznych stron. Do własnego serwera przesyłamy tylko nazwę strony, bez ciasteczka sesji i parametrów adresu. Wybór zmienisz w ustawieniach cookies."));
    const headings = index === 0 ? privacyTopics.map(t) : [];
    const Heading = standalone ? "h2" : "h3";

    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
        api<Contact>("/api/privacy/info", undefined, "GET", signal)
            .then(result => { if (!controller.signal.aborted) setInfo(result ?? null); })
            .catch(() => { if (!controller.signal.aborted) setInfo(null); });
        return () => controller.abort();
    }, []);

    function download() {
        const content = [title, version, t("Administrator i usługodawca"), contact,
            ...(index === 0 ? [info?.backups, info?.transfers] : []),
            ...paragraphs.flatMap((text, i) => [headings[i], text])].filter(Boolean).join("\n\n");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
        link.download = "Fitness-Tech-" + title + ".txt";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    return <div className="document-content">
        <div className="row document-meta">
            <small>Fitness-Tech · {version}</small>
            {!standalone && <a href={"/" + documentPaths[index] + "?lang=" + language} target="_blank" rel="noopener noreferrer">
                {t("Otwórz w nowej karcie")}
            </a>}
        </div>
        <Heading>{t("Administrator i usługodawca")}</Heading>
        <p aria-live="polite">{info?.email ? <>
            {parts.length > 0 && <>{parts.join(" · ")}<br /></>}
            <a href={"mailto:" + info.email}>{info.email}</a>
        </> : contact}</p>
        {index === 0 && info?.backups && <p>{info.backups}</p>}
        {index === 0 && info?.transfers && <p>{info.transfers}</p>}
        {paragraphs.map((text, i) => <div key={i}>
            {headings[i] && <Heading>{headings[i]}</Heading>}
            <p>{text}</p>
        </div>)}
        {index === 2 && <DeviceOptions />}
        <button className="outline" type="button" disabled={info === undefined} onClick={download}>{t("Pobierz tekst")}</button>
    </div>;
}

export function DocumentPage({ page }: { page: typeof documentPaths[number] }) {
    const index = documentPaths.indexOf(page);
    const language = useLanguage();
    const title = documents[language][index][0];
    usePage(page);

    return <main className="welcome privacy-page">
        <div className="masthead">
            <a href="/" className="brand-link"><Brand /></a>
            <ThemeSwitch />
        </div>
        <article>
            <h1>{title}</h1>
            <DocumentBody index={index} standalone />
            <a className="back-home" href="/">{t("Wróć do aplikacji")}</a>
        </article>
        <footer className="policies">
            {documentPaths.map((path, i) => i !== index && <a key={path} className="link" href={"/" + path + "?lang=" + language}>
                {documents[language][i][0]}
            </a>)}
        </footer>
    </main>;
}

export function NotFound() {
    usePage("missing");
    return <main className="welcome">
        <div className="masthead">
            <a href="/" className="brand-link"><Brand /></a>
            <ThemeSwitch />
        </div>
        <div className="access">
            <section className="signin missing">
                <strong>404</strong>
                <h1>{t("Nie znaleziono strony")}</h1>
                <p>{t("Sprawdź adres lub wróć do dziennika.")}</p>
                <a className="back-home" href="/">{t("Wróć do aplikacji")}</a>
            </section>
        </div>
        <Policies />
    </main>;
}

function CookieNotice({ settings }: { settings: () => void }) {
    const analytics = useAnalytics();
    const [error, setError] = useState(false);
    if (analytics !== null) return null;

    function choose(agree: boolean) {
        try {
            setAnalytics(agree);
        } catch {
            setError(true);
        }
    }

    return <aside className="cookie-notice" aria-label={t("Cookies i prywatność")}>
        <div>
            <strong>{t("Cookies i prywatność")}</strong>
            <p>{t("Cookies obsługują logowanie i CAPTCHA. Za Twoją zgodą policzymy też odsłony publicznych stron.")}</p>
            {error && <small role="alert">{t("Nie udało się zapisać wyboru. Statystyki pozostają wyłączone.")}</small>}
        </div>
        <div className="cookie-actions">
            <button type="button" className="link" onClick={settings}>{t("Ustawienia")}</button>
            <button type="button" className="outline" onClick={() => choose(false)}>{t("Bez statystyk")}</button>
            <button type="button" className="outline" onClick={() => choose(true)}>{t("Zezwól na statystyki")}</button>
        </div>
    </aside>;
}

export function Policies({ banner = false, registration = false }: { banner?: boolean; registration?: boolean }) {
    const available = documents[useLanguage()];
    const pages = registration ? available.slice(0, 2) : available;
    const [index, setIndex] = useState(0);
    const dialog = useRef<HTMLDialogElement>(null);
    const [open, setOpen] = useState(false);
    const title = pages[index][0];

    useEffect(() => {
        if (open) dialog.current?.showModal();
    }, [open]);

    function show(number: number) {
        setIndex(number);
        setOpen(true);
    }

    return <>
        {banner && <CookieNotice settings={() => show(2)} />}
        <div className="policies">
            {pages.map(([label], number) => <button key={label} className="link" type="button" aria-haspopup="dialog"
                onClick={() => show(number)}>{label}</button>)}
            <dialog ref={dialog} onClose={() => setOpen(false)} aria-label={title}>
                {open && <>
                    <div className="row">
                        <h2>{title}</h2>
                        <button type="button" onClick={() => dialog.current?.close()}>{t("Zamknij")}</button>
                    </div>
                    <div className="legal-body" tabIndex={0}>
                        <DocumentBody index={index} />
                    </div>
                </>}
            </dialog>
        </div>
    </>;
}
