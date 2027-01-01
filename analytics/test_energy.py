import json
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from main import app

ROOT = Path(__file__).resolve().parents[1]
PROFILES = json.loads((ROOT / "web/src/energy/profiles.json").read_text(encoding="utf-8"))
BASE = dict(day="2026-03-16", exercise="Wyciskanie na ławce", kg=80, reps=8)


class ExerciseEnergyTest(unittest.TestCase):
    client = TestClient(app)

    def send(self, *rows):
        return self.client.post("/internal/energy", json={
            "sets": [{**BASE, "id": i, **row} for i, row in enumerate(rows)],
            "profiles": PROFILES,
        })

    def test_mobile_and_web_snapshot_matches_database_seed(self):
        migration = ROOT / "api/src/main/resources/db/migration/V23__exercise_energy.sql"
        data = migration.read_text(encoding="utf-8").split("$profiles$")[1]
        seed = json.loads(data)
        update = migration.with_name("V25__workout_intensity.sql").read_text(encoding="utf-8")
        compound = json.loads(update.split("$compound$")[1])
        added = migration.with_name("V27__activity.sql").read_text(encoding="utf-8")
        self.assertEqual([compound if p["code"] == "compound" else p for p in seed]
                         + json.loads(added.split("$added$")[1]), PROFILES)
        names = [name for p in PROFILES for name in p["names"]]
        self.assertEqual(len(names), len(set(names)))

    def test_eight_distinct_movements_at_reference_load(self):
        rows = [dict(exercise=p["names"][0], recentMax=100) for p in PROFILES[:8]]
        results = self.send(*rows).json()
        self.assertEqual(len(results), 8)
        for i, p in enumerate(PROFILES[:8]):
            rate = results[str(i)]
            self.assertEqual(rate["method"], "profile")
            expected = (p["rates"][4] / 78.67 - 1 / 60) * 8 * p["minutes"] / p["reps"]
            self.assertAlmostEqual(rate["perKg"], expected)

    def test_tested_max_and_cap(self):
        rates = self.send(*[dict(kg=kg, recentMax=100) for kg in [12, 14, 80, 90]]).json()
        self.assertAlmostEqual(rates["1"]["perKg"], (4.03 / 78.67 - 1 / 60) * 32 / 60)
        self.assertLess(rates["0"]["perKg"], rates["1"]["perKg"])
        self.assertEqual(rates["2"]["perKg"], rates["3"]["perKg"])
        self.assertEqual(rates["3"]["relative"], 90)
        self.assertAlmostEqual(rates["3"]["seconds"], 8 * 60 * 0.44 / 8.64)
        self.assertEqual(rates["1"]["seconds"], 32)

    def test_uses_daily_best_and_reserve_without_lookahead(self):
        rates = self.send(dict(kg=40), dict(kg=80, rir=2),
                          dict(day="2026-03-17", kg=40)).json()
        self.assertLess(rates["0"]["perKg"], rates["1"]["perKg"])
        self.assertLess(rates["1"]["perKg"], rates["2"]["perKg"])

    def test_morning_rate_is_independent_of_a_later_workout(self):
        am = dict(kg=60, workoutId="morning")
        morning = self.send(am).json()["0"]
        both = self.send(am, dict(kg=95, workoutId="evening")).json()
        self.assertEqual(morning, both["0"])
        self.assertNotEqual(morning, self.send(am, dict(kg=95, workoutId="morning")).json()["0"])

    def test_missing_data_and_full_squat_use_met(self):
        rates = self.send(dict(exercise="Moje ćwiczenie"), dict(exercise="Przysiad"),
                          dict(exercise="Bench press", reps=15)).json()
        self.assertTrue(all(rate["method"] == "met" for rate in rates.values()))
        self.assertAlmostEqual(rates["1"]["perKg"], (5 - 1) * 8 * 4 / 3600)
        self.assertAlmostEqual(rates["2"]["perKg"], (3.5 - 1) * 15 * 4 / 3600)

    def test_base_rates_do_not_drop_as_load_increases(self):
        for profile in PROFILES[:8]:
            rows = [dict(exercise=profile["names"][0], kg=kg, recentMax=100)
                    for kg in [5, 12, 14, 16, 20, 24, 50, 80, 95]]
            rates = self.send(*rows).json()
            self.assertTrue(all(rate["method"] == "profile" for rate in rates.values()))
            values = [rates[str(i)]["perKg"] for i in range(len(rows))]
            self.assertEqual(values, sorted(values))
            self.assertEqual(rates["0"]["relative"], 5)

    def test_squats_and_romanian_deadlift_use_compound_met(self):
        names = ["RDL", "RumUŃski martwy ciąg", "Martwy ciąg rumuński (RDL)", "siady", "Przysiady ze sztangą"]
        result = self.send(*[dict(exercise=name) for name in names]).json()
        for i in range(len(names)):
            self.assertAlmostEqual(result[str(i)]["perKg"], (5 - 1) * 8 * 4 / 3600)

    def test_bodyweight_profiles(self):
        names = ["Pompki", "Podciąganie", "Wykroki", "Brzuszki", "Przysiad bez obciążenia", "Burpees"]
        result = self.send(*[dict(exercise=name) for name in names]).json()
        for i, met in enumerate([3.8, 3.8, 3.8, 3, 3, 3.8]):
            self.assertEqual(result[str(i)]["method"], "met")
            self.assertAlmostEqual(result[str(i)]["perKg"], (met - 1) * 32 / 3600)

    def test_invalid_load_or_reps(self):
        for row in [dict(kg=-1), dict(reps=0), dict(recentMax=0)]:
            self.assertEqual(self.send(row).status_code, 422)
