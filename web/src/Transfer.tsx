import { useRef, useState } from "react";
import { Plan, format } from "./domain";
import { t } from "./i18n";
import { parsePlan } from "./planTransfer";
import { Journal } from "./useDiary";

export function ImportPlan({ journal }: { journal: Journal }) {
    const file = useRef<HTMLInputElement>(null);
    const [plan, setPlan] = useState<Omit<Plan, "id">>();
    const [error, setError] = useState(false);
    const [saved, setSaved] = useState(false);

    async function read(input: File) {
        setError(false);
        setSaved(false);
        setPlan(undefined);
        try {
            if (input.size > 65536) throw new Error();
            setPlan(parsePlan(await input.text()));
        } catch {
            setError(true);
        }
    }

    return <div className="import-plan">
        <input hidden ref={file} type="file" accept=".json,application/json" aria-label={t("Plik planu")} onChange={event => {
            const input = event.target.files?.[0];
            if (input) void read(input);
            event.target.value = "";
        }} />
        <button className="link" disabled={journal.busy} onClick={() => file.current?.click()}>{t("Importuj plan JSON")}</button>
        {error && <small role="alert">{t("Wybierz prawidłowy plik JSON z Fitness-Tech do 64 KB.")}</small>}
        {saved && <small role="status">{t("Dodano osobną kopię planu.")}</small>}
        {plan && <div className="transfer-preview">
            <label>{t("Nazwa kopii")}<input value={plan.name} maxLength={80} onChange={event => setPlan({ ...plan, name: event.target.value })} /></label>
            {plan.exercises.map((item, index) => <div key={index} className="row"><span>{item.exercise}</span><b>{item.sets} × {item.reps} · {format(item.kg)} kg</b></div>)}
            <div className="row">
                <button className="link" disabled={journal.busy} onClick={() => setPlan(undefined)}>{t("Anuluj")}</button>
                <button className="primary" disabled={journal.busy || !plan.name.trim()} onClick={async () => {
                    if (await journal.add("plans", { ...plan, name: plan.name.trim() })) {
                        setPlan(undefined);
                        setSaved(true);
                    }
                }}>{t("Dodaj jako nowy plan")}</button>
            </div>
        </div>}
    </div>;
}
