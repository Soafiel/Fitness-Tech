import { allowed } from "./device";
import { t, useLanguage, switchLanguage } from "./i18n";
import { useState } from "react";

type Theme = "day" | "night";
const key = "journal-theme";

function apply(theme: Theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "night" ? "#081f18" : "#f8f7f2");
}

export function initializeTheme() {
    try {
        apply(allowed("settings") && localStorage.getItem(key) === "night" ? "night" : "day");
    } catch {
        apply("day");
    }
}

export function Brand() {
    return <span className="brand">Fitness-Tech</span>;
}

export function ThemeSwitch() {
    const language = useLanguage();
    const [night, setNight] = useState(document.documentElement.dataset.theme === "night");

    function change() {
        const next = night ? "day" : "night";
        apply(next);
        setNight(!night);
        try {
            if (allowed("settings")) localStorage.setItem(key, next);
        } catch {
            return;
        }
    }

    return <div className="preferences">
        <button type="button" className="language" title={language === "pl" ? "English" : "Polski"} onClick={switchLanguage}>
            {language === "pl" ? "EN" : "PL"}
        </button>
        <button type="button" className="theme" onClick={change}>
            {night ? t("Tryb dzienny") : t("Tryb nocny")}
        </button>
    </div>;
}
