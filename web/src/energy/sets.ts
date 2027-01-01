// Local equivalent of analytics/exercise_energy.py for guests and offline use.
// Data adapted from Reis et al. (2017), CC BY 4.0, tables 1 and 2:
// https://doi.org/10.1371/journal.pone.0181311 and Compendium 02052/02054.
import profiles from "./profiles.json";

type SetRow = {
    day: string; exercise: string; kg: number; reps: number;
    id?: number; rir?: number | null; testedMax?: boolean;
};
type Rate = { perKg: number; method: "profile" | "met" };
export type Rates = Record<string, Rate>;

function key(name: string) {
    return name.toLowerCase().replaceAll("ł", "l").normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export const profileNames = [
    "Wyciskanie na ławce", "Uginanie ramion", "Wyciskanie na skosie dodatnim", "Półprzysiad",
    "Wypychanie nogami na suwnicy", "Prostowanie nóg na maszynie", "Ściąganie drążka", "Prostowanie ramion na wyciągu"
];

export function suggestions(input: string) {
    const query = key(input);
    return query.length < 2 ? [] : profileNames.filter(name => key(name) !== query && key(name).includes(query)).slice(0, 3);
}

const byName = new Map(profiles.flatMap(p => p.names.map(n => [n, p] as const)));
const standard = profiles.find(p => p.code === "default")!;
const loads = [12, 16, 20, 24, 80];

function localRate(row: SetRow, maximum: number): Rate {
    const profile = byName.get(key(row.exercise)) ?? standard;
    const relative = maximum ? Math.min(80, 100 * row.kg / maximum) : 0;
    if (profile.rates && profile.minutes && profile.reps && relative >= 12) {
        const i = loads.findIndex((value, index) => index > 0 && value >= relative);
        const t = (relative - loads[i - 1]) / (loads[i] - loads[i - 1]);
        const gross = profile.rates[i - 1] + t * (profile.rates[i] - profile.rates[i - 1]);
        const seconds = 4 + Math.max(0, (relative - 24) / 56) * (60 * profile.minutes / profile.reps - 4);
        return { perKg: Math.max(0, gross / 78.67 - 1 / 60) * row.reps * seconds / 60, method: "profile" };
    }
    return { perKg: ((profile.met ?? standard.met!) - 1) * row.reps * 4 / 3600, method: "met" };
}

export function setEnergy(entries: SetRow[], bodyKg: number | null, rates?: Rates, selected = entries) {
    if (!selected.length || bodyKg == null) return null;
    const maxes = new Map<string, number>();
    const tests = new Map<string, number>();
    const group = (s: SetRow) => s.day + "/" + s.exercise.trim().toLowerCase();
    for (const row of entries) {
        const n = row.reps + (row.rir ?? 0);
        const id = group(row);
        if (row.testedMax) tests.set(id, Math.max(tests.get(id) ?? 0, row.kg));
        if (n <= 12) maxes.set(id, Math.max(maxes.get(id) ?? 0, n === 1 ? row.kg : row.kg * (1 + n / 30)));
    }
    const items = new Map<string, { name: string; sets: number; reps: number; kcal: number; met: boolean }>();
    let total = 0;
    for (const row of selected) {
        const server = row.id == null ? undefined : rates?.[row.id];
        const rate = server && Number.isFinite(server.perKg) && server.perKg >= 0 ? server
            : localRate(row, tests.get(group(row)) ?? maxes.get(group(row)) ?? 0);
        const name = row.exercise.trim();
        const id = name.toLowerCase();
        const item = items.get(id) ?? { name, sets: 0, reps: 0, kcal: 0, met: false };
        item.sets++;
        item.reps += row.reps;
        item.met ||= rate.method === "met";
        item.kcal += rate.perKg * bodyKg;
        total += rate.perKg * bodyKg;
        items.set(id, item);
    }
    return { total, items: Array.from(items.values()) };
}

export function approx(kcal: number) {
    return (kcal < 0.5 ? "< 1" : "≈ " + Math.round(kcal)) + " kcal";
}
