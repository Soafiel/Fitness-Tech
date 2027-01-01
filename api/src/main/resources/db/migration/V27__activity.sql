ALTER TABLE plans ADD COLUMN intensity TEXT NOT NULL DEFAULT 'regular'
    CHECK (intensity IN ('low', 'regular', 'high', 'peak'));
UPDATE plans SET intensity = 'high' WHERE vigorous;
ALTER TABLE plans DROP COLUMN vigorous;

ALTER TABLE training_sets ADD COLUMN intensity TEXT NOT NULL DEFAULT 'regular'
    CHECK (intensity IN ('low', 'regular', 'high', 'peak'));
UPDATE training_sets SET intensity = 'high' WHERE vigorous;
ALTER TABLE training_sets DROP COLUMN vigorous;

CREATE TABLE daily_movement (
    owner BIGINT NOT NULL REFERENCES accounts ON DELETE CASCADE,
    day DATE NOT NULL,
    steps INTEGER CHECK (steps BETWEEN 0 AND 200000),
    excluded INTEGER NOT NULL CHECK (excluded BETWEEN 0 AND COALESCE(steps, 0)),
    kg NUMERIC(5,2) CHECK (kg BETWEEN 30 AND 400),
    minutes INTEGER CHECK (minutes BETWEEN 0 AND 1440),
    intensity TEXT NOT NULL CHECK (intensity IN ('low', 'regular', 'high', 'peak')),
    PRIMARY KEY (owner, day)
);

-- Adult Compendium 02022 / 02056. Moderate calisthenics as a proxy for burpees.
INSERT INTO exercise_energy (code, profile)
SELECT item->>'code', item FROM jsonb_array_elements($added$
[{"code": "pushup", "names": ["pompki", "pompka", "push up", "push ups", "pushups", "pushup"], "met": 3.8},
{"code": "pullup", "names": ["podciaganie", "podciaganie na drazku", "podciaganie nachwytem", "pull up", "pull ups", "pullup", "pullups"], "met": 3.8},
{"code": "lunge", "names": ["wykroki", "zakroki", "lunge", "lunges", "reverse lunge", "reverse lunges"], "met": 3.8},
{"code": "crunch", "names": ["spiecia brzucha", "brzuszki", "crunch", "crunches", "sit up", "sit ups"], "met": 3},
{"code": "air-squat", "names": ["przysiad bez obciazenia", "przysiady bez obciazenia", "air squat", "air squats", "bodyweight squat", "bodyweight squats"], "met": 3},
{"code": "burpee", "names": ["burpee", "burpees", "padnij powstan"], "met": 3.8}]
$added$::jsonb) AS item;
