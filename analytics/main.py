from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from exercise_energy import EnergyRequest, calculate
from food import router
from training import History, analyze

app = FastAPI(
    title="Fitness-Tech Analytics",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url="/engine/openapi.json",
)
app.include_router(router)


@app.exception_handler(RequestValidationError)
async def invalid_input(request, exception):
    return JSONResponse(status_code=422, content={"detail": "Sprawdź przesłane dane."})


@app.post("/engine/analyze")
def insights(history: History):
    return analyze(history)


@app.get("/engine/health")
def health():
    return {"status": "ok"}


@app.post("/internal/energy", include_in_schema=False)
def energy(request: EnergyRequest):
    return calculate(request)
