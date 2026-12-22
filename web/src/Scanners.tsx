import { Skeleton } from "./Load";
import { t } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { api, message } from "./api";
import { Portion } from "./nutrition";

function frame(source: CanvasImageSource, width: number, height: number) {
    if (!width || !height) throw new Error(t("Poczekaj na obraz z aparatu."));
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.83);
}

function CameraView({ capture, close }: { capture: (data: string) => void; close: () => void }) {
    const video = useRef<HTMLVideoElement>(null);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        let stream: MediaStream | undefined;

        function stop() {
            stream?.getTracks().forEach(track => track.stop());
        }

        async function open() {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
                audio: false
            });
            if (!active) {
                stop();
                return;
            }
            video.current!.srcObject = stream;
            await video.current!.play();
        }

        open().catch(() => {
            stop();
            if (active) setError(t("Nie udało się otworzyć aparatu. Zezwól na dostęp do kamery i użyj HTTPS lub localhost. Możesz też wybrać zdjęcie z galerii."));
        });
        return () => { active = false; stop(); };
    }, []);

    function take() {
        const source = video.current!;
        try {
            capture(frame(source, source.videoWidth, source.videoHeight));
        } catch (error) {
            setError(message(error));
        }
    }

    return <div className="stack">
        {error ? <p role="alert">{error}</p> : <>
            <video ref={video} aria-label={t("Zdjęcie do analizy")} playsInline muted autoPlay onCanPlay={() => setReady(true)} />
            <button className="primary" disabled={!ready} onClick={take}>{t("Zrób zdjęcie")}</button>
        </>}
        <button className="link" onClick={close}>{t("Zamknij aparat")}</button>
    </div>;
}

export function PhotoScan({ select, guest }: { guest: boolean; select: (result: Portion) => void }) {
    const [camera, setCamera] = useState(false);
    const [enabled, setEnabled] = useState<boolean>();
    const [consent, setConsent] = useState(false);
    const [photo, setPhoto] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const picker = useRef<HTMLInputElement>(null);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        if (!guest) api<{ enabled: boolean }>("/api/photo").then(result => setEnabled(result.enabled)).catch(() => setEnabled(false));
        return () => { alive.current = false; };
    }, []);

    async function choose(file?: File) {
        if (!file) return;
        setConsent(false);
        setPhoto("");
        setBusy(true);
        setError("");
        try {
            if (file.size > 20000000) throw new Error(t("Wybierz zdjęcie do 20 MB."));
            const image = await createImageBitmap(file);
            try {
                setPhoto(frame(image, image.width, image.height));
            } finally {
                image.close();
            }
        } catch {
            setError(t("Nie udało się wczytać zdjęcia. Wybierz plik JPG lub PNG do 20 MB."));
        } finally {
            setBusy(false);
        }
    }

    async function analyze() {
        if (guest || !consent || !enabled || busy || !photo) return;
        setBusy(true);
        setError("");
        try {
            const result = await api<Portion>("/api/photo", { image: photo.split(",")[1], consent });
            if (alive.current) select(result);
        } catch (error) {
            setError(message(error));
        } finally {
            setPhoto("");
            setConsent(false);
            setBusy(false);
        }
    }

    if (guest) return <p className="hint">{t("Skan AI wymaga logowania. Możesz użyć kodu kreskowego lub bazy PL.")}</p>;
    if (enabled === undefined) return <Skeleton compact label={t("Sprawdzam dostępność skanera…")} />;
    if (!enabled) return <p className="hint">{t("Skan AI jest wyłączony. Użyj bazy PL lub kodu kreskowego.")}</p>;

    return <div className="stack camera-tools">
        <p className="hint">{t("AI szacuje porcję, kalorie i makroskładniki. Wynik może być niedokładny. Przed dodaniem sprawdź wartości.")}</p>
        {camera ? <CameraView close={() => setCamera(false)} capture={data => { setPhoto(data); setConsent(false); setCamera(false); }} /> : <>
            {photo && <img className="meal-photo" src={photo} alt={t("Zdjęcie do analizy")} />}
            <div className="columns">
                <button className={photo ? "outline" : "primary"} disabled={busy} onClick={() => { setError(""); setCamera(true); }}>
                    {photo ? t("Powtórz") : t("Otwórz aparat")}
                </button>
                <button className="outline" disabled={busy} onClick={() => picker.current?.click()}>{t("Galeria")}</button>
            </div>
            <input ref={picker} type="file" className="image-input" aria-label={t("Zdjęcie posiłku")} hidden accept="image/*"
                onChange={event => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
            <small>{t("Dopiero po zatwierdzeniu zdjęcie trafi do OpenAI. Nie zapisujemy go w dzienniku.")}</small>
            {photo && <>
                <label className="consent"><input type="checkbox" checked={consent} disabled={busy}
                    onChange={event => setConsent(event.target.checked)} />
                    {t("Zgadzam się na wysłanie tego zdjęcia do OpenAI w celu analizy posiłku. Zdjęcie nie zawiera osób ani dokumentów.")}
                </label>
                <button className="primary" disabled={busy || !consent} onClick={analyze}>
                    {busy ? t("Analizuję zdjęcie…") : t("Wyślij do analizy AI")}
                </button>
                <button className="link" disabled={busy} onClick={() => { setPhoto(""); setConsent(false); }}>{t("Usuń zdjęcie")}</button>
            </>}
        </>}
        {error && <p role="alert">{error}</p>}
    </div>;
}

function Scanner({ found, close }: { found: (code: string) => void; close: () => void }) {
    const video = useRef<HTMLVideoElement>(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let stop: (() => void) | undefined;

        async function start() {
            const { BrowserMultiFormatReader } = await import("@zxing/browser");
            if (cancelled) return;
            const reader = new BrowserMultiFormatReader();
            const controls = await reader.decodeFromConstraints({
                video: { facingMode: { ideal: "environment" } }, audio: false
            }, video.current!, result => {
                if (cancelled || !result) return;
                const code = result.getText();
                if (/^(\d{8}|\d{12,14})$/.test(code)) {
                    cancelled = true;
                    found(code);
                }
            });
            stop = () => controls.stop();
            if (cancelled) stop();
        }

        start().catch(() => setError(true));
        return () => { cancelled = true; stop?.(); };
    }, []);

    return <div>
        {error ? <p role="alert">{t("Kamera jest niedostępna. Sprawdź HTTPS i uprawnienia lub wpisz kod.")}</p> :
            <video ref={video} aria-label={t("Kod kreskowy")} muted playsInline />}
        <button className="link" onClick={close}>{t("Zamknij skaner")}</button>
    </div>;
}

export function BarcodeScan({ lookup }: { lookup: (code: string) => Promise<void> }) {
    const [camera, setCamera] = useState(false);
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function find(value: string) {
        setCamera(false);
        setCode(value);
        setError("");
        setBusy(true);
        try {
            await lookup(value);
        } catch (error) {
            setError(message(error));
        } finally {
            setBusy(false);
        }
    }

    return <div className="stack">
        {camera ? <Scanner found={find} close={() => setCamera(false)} /> :
            <button className="primary" disabled={busy} onClick={() => { setError(""); setCamera(true); }}>{t("Skanuj kamerą")}</button>}
        <form autoComplete="off" onSubmit={event => { event.preventDefault(); void find(code); }}>
            <label>{t("Kod kreskowy")}
                <input value={code} disabled={busy} placeholder={t("Wpisz cyfry z opakowania")} onChange={event => setCode(event.target.value)} inputMode="numeric" pattern="[0-9]{8}|[0-9]{12,14}" required />
            </label>
            <button disabled={busy || camera}>{busy ? t("Szukam…") : t("Wyszukaj produkt")}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <small>{t("Jeśli kodu nie ma w bazie PL, sprawdzimy go online w Open Food Facts.")}</small>
    </div>;
}
