import { t } from "./i18n";
import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import { validNickname } from "./nickname";

type Field = "email" | "nickname";
type Status = "idle" | "invalid" | "checking" | "available" | "taken" | "unverified" | "private";

export function useAvailability(field: Field, input: string, enabled: boolean) {
    const value = input.toLowerCase();
    const valid = field === "nickname" ? validNickname(input) : /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(value);
    const [result, setResult] = useState<{ value: string; status: Status }>();

    useEffect(() => {
        setResult(undefined);
        if (!enabled || !valid) return;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const response = await api<{ available: boolean | null }>("/api/auth/availability", { [field]: value },
                    "POST", AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]));
                if (!controller.signal.aborted) {
                    setResult({ value, status: response.available === null ? "private" : response.available ? "available" : "taken" });
                }
            } catch (error) {
                if (!controller.signal.aborted) {
                    setResult({ value, status: error instanceof ApiError && error.status === 400 ? "invalid" : "unverified" });
                }
            }
        }, 450);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [enabled, field, valid, value]);

    const status: Status = !enabled || !value ? "idle" : !valid ? "invalid" :
        result?.value === value ? result.status : "checking";
    return {
        status,
        invalid: status === "taken" || status === "invalid",
        ready: status === "available" || status === "unverified" || status === "private"
    };
}

export function Availability({ field, status }: { field: Field; status: Status }) {
    const email = field === "email";
    const labels = {
        idle: "",
        private: t("Adres sprawdzimy po potwierdzeniu kodu z wiadomości."),
        invalid: email ? t("Sprawdź format adresu e-mail.") : t("Sprawdź zasady tworzenia nicku."),
        checking: email ? t("Sprawdzam e-mail…") : t("Sprawdzam nick…"),
        taken: email ? t("Ten e-mail jest już zajęty.") : t("Ten nick jest już zajęty."),
        available: email ? t("E-mail jest dostępny.") : t("Nick jest dostępny."),
        unverified: t("Nie udało się sprawdzić dostępności. Spróbujemy ponownie przy wysyłaniu kodu.")
    };
    return <small id={field + "-availability"} className="availability" data-status={status}
        role="status" aria-live="polite">{labels[status]}</small>;
}
