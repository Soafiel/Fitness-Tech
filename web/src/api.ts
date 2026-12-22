import { finishLogout } from "./session";
import { captchaHeaders } from "./Captcha";
import { t } from "./i18n";
export class SessionExpired extends Error { }

export class ApiError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

export async function api<T>(url: string, body?: unknown, method = body === undefined ? "GET" : "POST",
    signal?: AbortSignal): Promise<T> {
    if (url !== "/api/privacy/info") {
        await finishLogout().catch(() => { throw new SessionExpired(t("Sesja wygasła. Zaloguj się ponownie.")); });
    }
    const captcha = await captchaHeaders(url, method);
    const response = await fetch(url, {
        method,
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Journal": "1", ...captcha },
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(48000)
    }).catch(() => {
        throw new Error(t("Brak połączenia z serwerem. Spróbuj ponownie."));
    });

    if (response.status === 401 && url !== "/api/auth/login") {
        throw new SessionExpired(t("Sesja wygasła. Zaloguj się ponownie."));
    }
    const text = await response.text();
    if (!response.ok) {
        const messages: Record<number, string> = {
            400: url === "/api/auth/verify" || url === "/api/auth/nickname/confirm" ? t("Nieprawidłowy kod. Sprawdź najnowszą wiadomość.") : t("Sprawdź poprawność danych."),
            401: t("Błędny e-mail, nick lub hasło."),
            403: url === "/api/auth/password" ? t("Obecne hasło jest nieprawidłowe.") : t("Brak uprawnień."),
            409: url === "/api/auth/password" ? t("Hasło zostało już zmienione. Zaloguj się ponownie.") : t("Konto z tym adresem już istnieje."),
            410: url === "/api/auth/nickname/confirm" ? t("Kod jest już nieważny. Poproś o nowy.") : t("Kod stracił ważność. Poproś o nowy kod lub rozpocznij rejestrację jeszcze raz."),
            422: url.startsWith("/api/auth/") ? t("Ten nick jest już zajęty. Wybierz inny.") : t("Sprawdź poprawność danych."),
            503: url.startsWith("/api/auth/") ? t("Nie udało się wysłać wiadomości. Spróbuj ponownie później.") : t("Usługa jest chwilowo niedostępna."),
            412: t("CAPTCHA jest błędna lub wygasła. Spróbuj ponownie."),
            428: t("Zaakceptuj aktualny regulamin. W razie potrzeby odśwież stronę."),
            413: t("Plik jest za duży."),
            429: url === "/api/auth/register" || url === "/api/auth/resend" || url === "/api/auth/nickname" ?
                t("Odczekaj minutę. Jeśli limit dobowy został wyczerpany, spróbuj jutro.") : t("Za dużo prób. Odczekaj chwilę.")
        };
        if (url === "/api/auth/google/start") messages[503] = t("Nie udało się rozpocząć logowania przez Google.");
        if (url === "/api/auth/google/link") messages[409] = t("Konto jest już połączone lub wybrany nick jest zajęty.");
        if (url === "/api/auth/reset") {
            messages[410] = t("Kod jest błędny lub wygasł. Po pięciu próbach poproś o nowy.");
            messages[400] = t("Podaj inne hasło zgodne z wymaganiami.");
        }
        if (url === "/api/photo") {
            messages[429] = t("Skaner jest zajęty lub osiągnięto limit. Wybierz produkt z bazy.");
            messages[422] = t("Nie udało się rozpoznać porcji. Spróbuj innego zdjęcia.");
        }
        if (url === "/api/privacy/withdraw") messages[403] = t("Obecne hasło jest nieprawidłowe.");
        if (url === "/api/auth/delete") messages[403] = t("Sprawdź hasło i potwierdzenie.");
        if (url === "/api/schedule") messages[409] = t("Ten trening już zaplanowano lub plan jest niedostępny.");
        const detail = text.startsWith("{") ? JSON.parse(text).detail : undefined;
        throw new ApiError(response.status, (typeof detail === "string" && t(detail)) || messages[response.status] || t("Nie udało się wykonać operacji. Spróbuj ponownie."));
    }
    return (text ? JSON.parse(text) : undefined) as T;
}

export function message(error: unknown) {
    return error instanceof Error ? error.message : t("Spróbuj ponownie.");
}
