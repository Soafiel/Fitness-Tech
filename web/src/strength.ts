import { effective, Entry, estimate, matches, methods, ordered, StrengthProfile } from "./domain";

export function historyFor(sets: Entry[], exercise: string) {
    return ordered(sets.filter(item => matches(item.exercise, exercise))).slice(-5000);
}

export function calibrate(history: Entry[]): StrengthProfile {
    const sessions = new Map<string, Entry[]>();
    for (const entry of history) {
        if (!sessions.has(entry.day)) sessions.set(entry.day, []);
        sessions.get(entry.day)!.push(entry);
    }
    const errors: number[][] = [];
    let tested: number | null = null;
    let candidate: Entry | undefined;
    for (const [day, entries] of sessions) {
        const working = entries.filter(entry => entry.reps >= 2 && effective(entry) <= 12);
        if (working.length) {
            candidate = working.sort((a, b) => b.kg - a.kg || effective(b) - effective(a))[0];
        }
        const tests = entries.filter(entry => entry.testedMax);
        if (!tests.length) continue;
        const actual = Math.max(...tests.map(entry => entry.kg));
        tested = Math.max(tested ?? 0, actual);
        const series = candidate;
        if (series && Date.parse(day) - Date.parse(series.day) <= 7 * 86400000) {
            errors.push(methods.map(method => Math.abs(estimate(series, method)! - actual) / actual));
        }
        candidate = undefined;
    }
    const recent = errors.slice(-12);
    if (!recent.length) return { method: "Epley", samples: 0, tested, error: null };
    const scores = methods.map((_, i) => recent.reduce((sum, row) => sum + row[i], 0) / recent.length);
    const best = Math.min(...scores);
    return { method: methods[scores.indexOf(best)], samples: recent.length, tested, error: best * 100 };
}

export function dailyBests(entries: Entry[]) {
    const days = new Map<string, Entry>();
    for (const entry of entries) {
        const best = days.get(entry.day);
        if (!best || entry.kg > best.kg || (entry.kg === best.kg && entry.reps > best.reps)) {
            days.set(entry.day, entry);
        }
    }
    return ordered(Array.from(days.values()));
}
