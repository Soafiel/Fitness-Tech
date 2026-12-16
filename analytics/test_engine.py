import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app


class EngineTest(unittest.TestCase):
    client = TestClient(app)

    def history(self, weights, fatigue=2):
        sets = [
            {"day": f"2025-01-0{i}", "kg": kg, "reps": 5, "fatigue": fatigue}
            for i, kg in enumerate(weights, 1)
        ]
        return self.client.post("/engine/analyze", json={"sets": sets}).json()

    def test_no_rating_uses_history(self):
        def weights(values):
            entries = [
                {"day": f"2026-01-0{i}", "kg": kg, "reps": 5}
                for i, kg in enumerate(values, 1)
            ]
            return self.client.post("/engine/analyze", json={"sets": entries}).json()[
                "weeks"
            ]

        self.assertEqual(weights([80]), [80, 80, 80])
        self.assertEqual(weights([80, 80]), [80, 80, 80])
        self.assertEqual(weights([80, 100]), [102.5, 105, 107.5])
        self.assertEqual(weights([85, 80]), [76, 76, 80])

    def test_estimate_and_volume(self):
        data = self.history([90])
        self.assertEqual(data["points"][0]["max"], 105)
        self.assertEqual(data["volume"], 450)
        self.assertEqual(data["weeks"], [90, 90, 90])

    def test_plateau_needs_four_different_days(self):
        self.assertTrue(self.history([90] * 4)["plateau"])
        entry = {"day": "2025-01-01", "kg": 90, "reps": 1, "fatigue": 1}
        data = self.client.post("/engine/analyze", json={"sets": [entry] * 4}).json()
        self.assertFalse(data["plateau"])
        self.assertEqual(data["points"][0]["max"], 90)
        self.assertEqual(data["volume"], 360)

    def test_fatigue_and_trend(self):
        self.assertLess(self.history([100, 100], 5)["weeks"][0], 100)
        self.assertLess(self.history([110, 100])["weeks"][0], 100)
        self.assertEqual(self.history([95, 100])["weeks"][0], 102.5)
        self.assertEqual(
            self.client.post("/engine/analyze", json={"sets": []}).status_code, 422
        )

    @patch("food.fetch")
    def test_product(self, fetch):
        fetch.return_value = {
            "product": {"product_name": "Test", "nutriments": {"energy-kcal_100g": 42}}
        }
        self.assertEqual(
            self.client.get("/engine/product/12345678").json()["calories"], 42
        )
        self.assertEqual(self.client.get("/engine/product/abc").status_code, 400)
        fetch.return_value = {}
        self.assertEqual(self.client.get("/engine/product/12345678").status_code, 404)

    @patch("food.fetch")
    def test_barcode_fields(self, fetch):
        fetch.return_value = {
            "product": {
                "product_name_pl": "Mleko",
                "product_quantity_unit": "ml",
                "nutriments": {
                    "energy-kcal_100g": 47,
                    "proteins_100g": "3.2",
                    "carbohydrates_100g": 4.6,
                    "fat_100g": 2,
                    "sugars_100g": 0,
                    "saturated-fat_100g": 1.3,
                    "fiber_100g": -1,
                },
            }
        }
        item = self.client.get("/engine/product/12345678").json()
        self.assertEqual(item["protein"], 3.2)
        self.assertEqual(item["unit"], "ml")
        self.assertEqual(item["carbs"], 4.6)
        self.assertEqual(item["saturatedFat"], 1.3)
        self.assertEqual(item["sugars"], 0)
        self.assertIsNone(item["fiber"])

    @patch.dict("os.environ", {"OPENAI_API_KEY": "test"})
    @patch("food.fetch")
    def test_incomplete_estimate(self, fetch):
        fetch.return_value = {
            "output": [
                {
                    "content": [
                        {
                            "type": "output_text",
                            "text": json.dumps(
                                {
                                    "food": True,
                                    "name": "Test",
                                    "grams": 80,
                                    "calories": 55,
                                }
                            ),
                        }
                    ]
                }
            ]
        }
        result = self.client.post(
            "/engine/photo", json={"image": "/9j//9k="}, headers={"X-Journal": "1"}
        )
        self.assertEqual(result.status_code, 422)

    @patch.dict("os.environ", {"OPENAI_API_KEY": "test"})
    @patch("food.fetch")
    def test_recognition(self, fetch):
        meal = {
            "name": "Ryż",
            "grams": 100,
            "calories": 120,
            "protein": 2.5,
            "carbs": 27,
            "fat": 0.3,
            "sugars": 0.1,
            "fiber": 0.4,
            "saturatedFat": 0.1,
        }
        for food in [True, False]:
            fetch.return_value = {
                "output": [
                    {
                        "content": [
                            {
                                "type": "output_text",
                                "text": json.dumps({"food": food, **meal}),
                            }
                        ]
                    }
                ]
            }
            result = self.client.post(
                "/engine/photo", json={"image": "/9j//9k="}, headers={"X-Journal": "1"}
            )
            if food:
                self.assertEqual(result.json(), meal)
            else:
                self.assertEqual(result.status_code, 422)

    @patch.dict("os.environ", {"OPENAI_API_KEY": ""})
    def test_disabled_scanner(self):
        result = self.client.post(
            "/engine/photo", json={"image": ""}, headers={"X-Journal": "1"}
        )
        self.assertEqual(result.status_code, 503)

    def test_individual_max(self):
        day = "2026-04-04"
        row = {"day": day, "kg": 90, "reps": 3, "rir": 2}
        test = {"day": day, "kg": 101.25, "reps": 1, "testedMax": True}

        def profile(*sets):
            return self.client.post("/engine/analyze", json={"sets": sets}).json()

        result = profile(row, test)
        self.assertEqual(
            result["profile"],
            {"method": "Brzycki", "samples": 1, "error": 0.0, "tested": 101.25},
        )
        self.assertEqual(result["volume"], 371.25)
        self.assertEqual(result["points"][0]["max"], 101.25)
        self.assertEqual(result["weeks"], [90, 90, 90])
        self.assertEqual(profile(row)["points"][0]["max"], 105)
        self.assertEqual(
            profile(row, dict(test, kg=105.72))["profile"]["method"], "Lombardi"
        )
        self.assertEqual(
            profile(row, dict(test, testedMax=False))["profile"]["samples"], 0
        )
        self.assertEqual(
            profile(row, dict(test, day="2026-04-11"))["profile"]["samples"], 1
        )
        self.assertEqual(
            profile(row, dict(test, day="2026-04-12"))["profile"]["samples"], 0
        )
        self.assertEqual(
            profile(row, test, dict(test, day="2026-04-05"))["profile"]["samples"], 1
        )
        self.assertEqual(profile(test)["weeks"], [])

    def test_long_sets_and_invalid_max(self):
        row = {"day": "2026-04-04", "kg": 25, "reps": 12, "rir": 1}
        result = self.client.post("/engine/analyze", json={"sets": [row]}).json()
        self.assertIsNone(result["points"][0]["max"])
        self.assertEqual(result["volume"], 300)
        self.assertEqual(result["weeks"], [])
        for bad in [
            {"rir": -1},
            {"rir": 6},
            {"rir": 1.5},
            {"testedMax": True},
            {"reps": 1, "testedMax": True},
        ]:
            response = self.client.post("/engine/analyze", json={"sets": [row | bad]})
            self.assertEqual(response.status_code, 422)
