import { t } from "./i18n";
import { levels, options, type Level, isWorkoutType, workoutLabels, workoutTypes, type WorkoutCategory } from "./workouts/types";

type Props = { value: WorkoutCategory; change: (value: WorkoutCategory) => void; disabled?: boolean; filter?: boolean };

export function WorkoutSelect({ value, change, disabled, filter }: Props) {
    return <label>{t("Rodzaj treningu")}
        <select value={value ?? ""} disabled={disabled}
            onChange={({ target }) => change(isWorkoutType(target.value) ? target.value : null)}>
            <option value="">{filter ? t("Wszystkie rodzaje") : t("Bez kategorii")}</option>
            {workoutTypes.map(type => <option key={type} value={type}>{t(workoutLabels[type])}</option>)}
        </select>
    </label>;
}

export function WorkoutTag({ value }: { value?: WorkoutCategory }) {
    return value ? <span className="tag">{t(workoutLabels[value])}</span> : null;
}

export function Intensity({ value, change, disabled }: { value: Level; change: (high: Level) => void; disabled?: boolean }) {
    return <label>{t("Intensywność treningu")}
        <select value={value} disabled={disabled}
            onChange={event => change(event.target.value as Level)}>
            {options.map(key => <option key={key} value={key}>{t(levels[key])}</option>)}
        </select>
    </label>;
}
