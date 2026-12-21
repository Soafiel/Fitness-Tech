import os
from math import isfinite

import httpx
from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/engine")


async def fetch(method, url, **kwargs):
    try:
        async with httpx.AsyncClient(timeout=35) as client:
            response = await client.request(method, url, **kwargs)
            if method == "GET" and response.status_code == 404:
                raise HTTPException(404, "Brak produktu w bazie.")
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Usługa nie odpowiada. Uzupełnij dane ręcznie.")


def value(nutrients, key, upper=100):
    raw = nutrients.get(key + "_100g")
    if raw is None or isinstance(raw, bool):
        return None
    try:
        number = float(raw)
    except (TypeError, ValueError):
        return None
    return number if isfinite(number) and 0 <= number <= upper else None


@router.get("/product/{code}")
async def product(code: str):
    if not code.isascii() or not code.isdigit() or len(code) not in (8, 12, 13, 14):
        raise HTTPException(400, "Sprawdź kod produktu.")
    data = await fetch(
        "GET",
        f"https://world.openfoodfacts.org/api/v2/product/{code}.json",
        params={
            "fields": "product_name_pl,product_name,brands,nutriments,product_quantity_unit,quantity,serving_quantity_unit"
        },
        headers={
            "User-Agent": os.getenv(
                "OFF_USER_AGENT", "Fitness-Tech/1.0 (http://localhost:8080)"
            )
        },
    )
    item = data.get("product") or {}
    name = item.get("product_name_pl") or item.get("product_name")
    nutrients = item.get("nutriments") or {}
    kcal = value(nutrients, "energy-kcal", 1000)
    if not name or kcal is None:
        raise HTTPException(404, "Brak produktu lub wartości kcal w bazie.")
    unit = str(
        item.get("product_quantity_unit") or item.get("serving_quantity_unit") or ""
    ).lower()
    if not unit:
        quantity = str(item.get("quantity") or "").strip().lower()
        if quantity.endswith(("ml", "cl", "dl", " l")):
            unit = "ml"
    return {
        "name": name[:100],
        "brand": str(item.get("brands") or "")[:100],
        "unit": "ml" if unit in ("ml", "l", "cl", "dl") else "g",
        "grams": 100,
        "barcode": code,
        "calories": kcal,
        "protein": value(nutrients, "proteins"),
        "carbs": value(nutrients, "carbohydrates"),
        "fat": value(nutrients, "fat"),
        "sugars": value(nutrients, "sugars"),
        "fiber": value(nutrients, "fiber"),
        "saturatedFat": value(nutrients, "saturated-fat"),
    }
