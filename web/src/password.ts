import { t } from "./i18n";
export function passwordRules(password: string) {
    return [
        { label: t("co najmniej 8 znaków"), met: Array.from(password).length >= 8 },
        { label: t("małą literę"), met: /\p{Ll}/u.test(password) },
        { label: t("wielką literę"), met: /\p{Lu}/u.test(password) },
        { label: t("cyfrę"), met: /\p{Nd}/u.test(password) },
        { label: t("znak specjalny (np. ! lub #)"), met: /[\p{P}\p{S}]/u.test(password) }
    ];
}
