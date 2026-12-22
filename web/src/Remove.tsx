import { t } from "./i18n";
export function Remove({ action, busy, label }: { label: string; action: () => void; busy: boolean }) {
    return <button type="button" className="remove" aria-label={t("Usuń") + " · " + label} disabled={busy} onClick={action}>{t("Usuń")}</button>;
}
