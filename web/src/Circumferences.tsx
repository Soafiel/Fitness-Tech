import { FormEvent, useState } from "react";
import { format, localDay, Measurement } from "./domain";
import { t } from "./i18n";
import { Remove } from "./Remove";
import { Journal } from "./useDiary";

export function Circumferences({ journal }: { journal: Journal }) {
    const labels = {
        waist: t("Pas"), arm: t("Biceps"), chest: t("Klatka piersiowa"),
        hips: t("Biodra"), thigh: t("Udo"), calf: t("Łydka")
    };
    const [kind, select] = useState<Measurement["kind"]>("waist");
    const [day, setDay] = useState(localDay());
    const [input, setInput] = useState<string>();
    const [saved, setSaved] = useState(false);
    const rows = journal.data.measurements.filter(item => item.kind === kind).sort((a, b) => b.day.localeCompare(a.day));
    const current = rows.find(item => item.day === day);
    const value = input ?? current?.cm.toString() ?? "";
    const delta = rows.length > 1 ? rows[0].cm - rows.at(-1)!.cm : null;

    function edit(date: string) {
        setDay(date);
        setInput(undefined);
        setSaved(false);
    }

    async function save(event: FormEvent) {
        event.preventDefault();
        if (await journal.add("measurements", { day, kind, cm: Number(value) })) {
            setSaved(true);
            setInput(undefined);
        }
    }

    return <div className="grid">
        <section>
            <h2>{t("Obwody ciała")}</h2>
            <form onSubmit={save}>
                <label>{t("Część ciała")}
                    <select value={kind} onChange={event => {
                        select(event.target.value as Measurement["kind"]);
                        edit(day);
                    }}>
                        {Object.entries(labels).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
                    </select>
                </label>
                <label>{t("Data pomiaru")}<input type="date" required min="1900-01-01" max={localDay()} value={day} onChange={event => edit(event.target.value)} /></label>
                <label>{t("Obwód (cm)")}<input type="number" step="0.1" inputMode="decimal" min="1" max="400" required value={value}
                    onChange={event => { setInput(event.target.value); setSaved(false); }} /></label>
                <button className="primary" disabled={journal.busy}>{current ? t("Zaktualizuj pomiar") : t("Dodaj pomiar")}</button>
                {saved && <small role="status">{t("Zapisano pomiar.")}</small>}
            </form>
        </section>
        <section>
            <h2>{labels[kind]}</h2>
            {!rows.length && <p>{t("Dodaj pierwszy pomiar obwodu.")}</p>}
            {delta !== null && <p className="hint">{t("Zmiana od początku")} · {delta > 0 ? "+" : ""}{format(delta)} cm</p>}
            {rows.map(item => <div className="row" key={item.id}>
                <button className="link" onClick={() => edit(item.day)}>{item.day}</button>
                <b>{format(item.cm)} cm</b>
                <Remove label={labels[kind] + " · " + item.day} busy={journal.busy} action={() => { edit(day); void journal.remove("measurements", item.id); }} />
            </div>)}
        </section>
    </div>;
}
