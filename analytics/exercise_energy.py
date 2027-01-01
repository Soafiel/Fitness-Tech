"""Estimate active energy of logged sets, excluding rest between them.

Reis et al. (2017), https://doi.org/10.1371/journal.pone.0181311, tables 1–2.
Interpolation, using the ratio of group means for tempo and scaling by body
mass are app assumptions. The paper's 80% rates are themselves extrapolated.
"""

import re
import unicodedata

import numpy as np
from pydantic import BaseModel, Field

from training import Entry, estimate

LOADS = (12, 16, 20, 24, 80)
REFERENCE_KG = 78.67
SECONDS_PER_REP = 4.0


class LoggedSet(Entry):
    id: int
    exercise: str = Field(min_length=1, max_length=80)
    workoutId: str | None = Field(default=None, max_length=64)
    recentMax: float | None = Field(default=None, gt=0, le=1000)


class Profile(BaseModel):
    code: str
    names: list[str]
    rates: list[float] | None = Field(default=None, min_length=5, max_length=5)
    minutes: float | None = Field(default=None, gt=0)
    reps: float | None = Field(default=None, gt=0)
    met: float | None = Field(default=None, ge=1)


class EnergyRequest(BaseModel):
    sets: list[LoggedSet] = Field(max_length=5000)
    profiles: list[Profile] = Field(min_length=1, max_length=128)


def key(name):
    plain = unicodedata.normalize("NFD", name.lower().replace("ł", "l"))
    return " ".join(re.findall("[a-z0-9]+", "".join(
        char for char in plain if not unicodedata.combining(char)
    )))


def rate(row, profile, fallback, maximum):
    # Return active kcal/kg. Clients can apply a weight correction without
    # sending body mass or triggering a new request on every keystroke.
    ratio = 100 * row.kg / maximum if maximum else None
    if profile.rates and profile.minutes and profile.reps and ratio is not None:
        # Match the local calculator. Use the nearest endpoint outside the
        # sampled range and smooth the small dip at 16% for pulldowns.
        relative = max(12, min(80, ratio))
        gross = float(np.interp(relative, LOADS, np.maximum.accumulate(profile.rates)))
        fraction = max(0, (relative - 24) / 56)
        seconds = SECONDS_PER_REP + fraction * (
            60 * profile.minutes / profile.reps - SECONDS_PER_REP
        )
        per_minute = max(0, gross / REFERENCE_KG - 1 / 60)
        return {"perKg": per_minute * row.reps * seconds / 60, "method": "profile",
                "seconds": seconds * row.reps, "relative": ratio}

    # Compendium 02052/02054. Never substitute the half squat for a full squat.
    met = profile.met or fallback.met
    return {"perKg": (met - 1) * row.reps * SECONDS_PER_REP / 3600, "method": "met",
            "seconds": row.reps * SECONDS_PER_REP, "relative": ratio}


def calculate(request: EnergyRequest):
    profiles = {name: p for p in request.profiles for name in p.names}
    fallback = next(p for p in request.profiles if p.code == "default" and p.met)
    # A measured max from the same or a prior day takes precedence. Without
    # one use the best eligible set of the session, including reps in reserve.
    maxima = {}
    for row in request.sets:
        group = row.day, row.workoutId, row.exercise.strip().lower()
        maxima[group] = max(maxima.get(group, 0), estimate(row) or 0)

    result = {}
    for row in request.sets:
        profile = profiles.get(key(row.exercise), fallback)
        maximum = row.recentMax or maxima[row.day, row.workoutId, row.exercise.strip().lower()]
        result[row.id] = rate(row, profile, fallback, maximum)
    return result
