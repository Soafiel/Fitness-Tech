import { ReactNode, useEffect, useState } from "react";
import { message, SessionExpired } from "./api";
import { Diary } from "./domain";
import { t } from "./i18n";
import { Journal } from "./useDiary";

type Props<T> = {
    journal: Journal;
    request: (signal: AbortSignal) => Promise<{ data?: Partial<Diary>; value?: T }>;
    children: (value?: T) => ReactNode;
};

export function Skeleton({ label = t("Ładowanie dziennika…"), compact = false }: { label?: string; compact?: boolean }) {
    return <div className={compact ? "skeleton compact" : "skeleton"} role="status">
        <span>{label}</span>
        <div aria-hidden="true"><i /><i /><i /></div>
        {!compact && <div aria-hidden="true"><i /><i /><i /></div>}
    </div>;
}

export function Load<T>({ journal, request, children }: Props<T>) {
    const [result, setResult] = useState<{ value?: T }>();
    const [error, setError] = useState("");
    const [attempt, retry] = useState(0);

    useEffect(() => {
        if (journal.guest) return;
        const controller = new AbortController();
        request(controller.signal).then(({ data, value }) => {
            if (controller.signal.aborted) return;
            if (data) journal.populate(data);
            setResult({ value });
        }).catch(reason => {
            if (controller.signal.aborted) return;
            if (reason instanceof SessionExpired) journal.expire();
            else setError(message(reason));
        });
        return () => controller.abort();
    }, [attempt]);

    if (journal.guest || result) return children(result?.value);
    if (error) return <section><p role="alert">{error}</p>
        <button className="outline" onClick={() => { setError(""); retry(attempt + 1); }}>{t("Spróbuj ponownie")}</button>
    </section>;
    return <Skeleton />;
}
