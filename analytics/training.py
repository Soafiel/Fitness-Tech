from datetime import date

import numpy as np
from pydantic import BaseModel, Field, model_validator
from scipy.stats import linregress


class Entry(BaseModel):
    day: date
    kg: float = Field(ge=0.1, le=1000)
    reps: int = Field(ge=1, le=100)
    rir: int | None = Field(default=None, ge=0, le=5, strict=True)
    testedMax: bool = Field(default=False, strict=True)
    fatigue: int | None = Field(default=None, ge=1, le=5)

    @model_validator(mode="after")
    def check_test(self):
        if self.testedMax and (self.reps != 1 or self.rir):
            raise ValueError("Maksimum wymaga jednego powtórzenia bez zapasu.")
        return self

    @property
    def effective(self):
        return self.reps + (self.rir or 0)


class History(BaseModel):
    sets: list[Entry] = Field(min_length=1, max_length=5000)


METHODS = ("Epley", "Brzycki", "Lombardi")


def estimate(entry: Entry, method="Epley"):
    n = entry.effective
    if n > 12:
        return None
    if n == 1:
        return entry.kg
    if method == "Brzycki":
        return entry.kg * 36 / (37 - n)
    if method == "Lombardi":
        return entry.kg * n**0.1
    return entry.kg * (1 + n / 30)


def calibrate(sessions):
    errors = []
    best = None
    candidate = None
    for day, entries in sessions.items():
        working = [item for item in entries if item.reps >= 2 and item.effective <= 12]
        if working:
            candidate = max(working, key=lambda item: (item.kg, item.effective))
        tests = [item.kg for item in entries if item.testedMax]
        if not tests:
            continue
        actual = max(tests)
        best = max(best or 0, actual)
        if candidate and (day - candidate.day).days <= 7:
            errors.append(
                [
                    abs(estimate(candidate, method) - actual) / actual
                    for method in METHODS
                ]
            )
        candidate = None

    recent = errors[-12:]
    scores = np.mean(recent, axis=0) if recent else None
    index = int(np.argmin(scores)) if recent else 0
    return {
        "method": METHODS[index],
        "samples": len(recent),
        "tested": best,
        "error": round(float(scores[index]) * 100, 2) if recent else None,
    }


def analyze(history: History):
    sessions = {}
    for entry in sorted(history.sets, key=lambda item: item.day):
        sessions.setdefault(entry.day, []).append(entry)

    profile = calibrate(sessions)
    method = profile["method"]
    points = []
    for day, entries in sessions.items():
        values = [estimate(item, method) for item in entries if item.effective <= 12]
        points.append(
            {
                "day": day,
                "max": round(max(values), 2) if values else None,
                "volume": round(sum(item.kg * item.reps for item in entries), 2),
            }
        )

    result = {
        "profile": profile,
        "points": points,
        "volume": round(sum(point["volume"] for point in points), 2),
    }
    recent = np.array(
        [point["max"] for point in points if point["max"] is not None][-4:]
    )
    plateau = False
    if len(recent) == 4:
        slope = linregress(np.arange(4), recent).slope
        plateau = bool(
            abs(slope) < 0.005 * recent.mean()
            and np.ptp(recent) <= 0.03 * recent.mean()
        )

    last = sessions[points[-1]["day"]]
    working = [item for item in last if not item.testedMax and item.effective <= 12]
    if not working:
        return {
            **result,
            "plateau": plateau,
            "reason": "Do propozycji potrzeba serii roboczej z ostatniego dnia, do 12 powtórzeń łącznie z zapasem.",
            "weeks": [],
            "reps": None,
        }
    reference = max(working, key=lambda item: estimate(item, method))
    fatigue = max(
        (item.fatigue for item in last if item.fatigue is not None), default=None
    )
    trend_down = len(recent) > 1 and recent[-1] < recent[-2] * 0.97
    base = reference.kg

    if trend_down or (fatigue is not None and fatigue >= 4):
        reason = (
            "Ostatni wynik spadł o ponad 3%. Rozważ lżejszy tydzień."
            if trend_down
            else "W poprzednim wpisie zaznaczono duże zmęczenie. Rozważ lżejszy tydzień."
        )
        weights = [base * 0.95, base * 0.95, base]
    elif plateau:
        reason = "Cztery podobne wyniki. Sprawdź technikę i regenerację przed zwiększeniem ciężaru."
        weights = [base] * 3
    elif (
        len(recent) < 2
        or fatigue == 3
        or (fatigue is None and recent[-1] <= recent[-2])
    ):
        reason = "Na razie powtórz ciężar. Po następnym treningu porównaj wyniki."
        weights = [base] * 3
    else:
        reason = "Rozważ stopniowe zwiększenie ciężaru, jeśli możesz zachować technikę."
        weights = [base * (1 + 0.025 * week) for week in range(1, 4)]

    return {
        **result,
        "plateau": plateau,
        "reason": reason,
        "reps": reference.reps,
        "weeks": [max(0.1, min(1000, round(weight, 2))) for weight in weights],
    }
