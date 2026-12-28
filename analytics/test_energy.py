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
        self.assertEqual(json.loads(data), PROFILES)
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
        self.assertEqual(rates["2"], rates["3"])

    def test_uses_daily_best_and_reserve_without_lookahead(self):
        rates = self.send(dict(kg=40), dict(kg=80, rir=2),
                          dict(day="2026-03-17", kg=40)).json()
        self.assertLess(rates["0"]["perKg"], rates["1"]["perKg"])
        self.assertLess(rates["1"]["perKg"], rates["2"]["perKg"])

    def test_missing_data_and_full_squat_use_met(self):
        rates = self.send(dict(exercise="Moje ćwiczenie"), dict(exercise="Przysiad"),
                          dict(exercise="Bench press", reps=15), dict(kg=10, recentMax=100)).json()
        self.assertTrue(all(rate["method"] == "met" for rate in rates.values()))
        self.assertAlmostEqual(rates["1"]["perKg"], (5 - 1) * 8 * 4 / 3600)
        self.assertAlmostEqual(rates["2"]["perKg"], (3.5 - 1) * 15 * 4 / 3600)

    def test_invalid_load_or_reps(self):
        for row in [dict(kg=-1), dict(reps=0), dict(recentMax=0)]:
            self.assertEqual(self.send(row).status_code, 422)
