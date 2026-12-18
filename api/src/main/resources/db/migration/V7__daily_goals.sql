ALTER TABLE meals
    ADD COLUMN category VARCHAR(12) CHECK (category IN ('breakfast', 'brunch', 'lunch', 'snack', 'dinner')),
    ADD COLUMN eaten_at VARCHAR(5) CHECK (eaten_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

CREATE TABLE daily_goals (
    owner BIGINT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    water_ml INTEGER NOT NULL CHECK (water_ml BETWEEN 100 AND 6000),
    sex VARCHAR(6) CHECK (sex IN ('female', 'male')),
    age INTEGER CHECK (age BETWEEN 19 AND 78),
    height_cm NUMERIC(4, 1) CHECK (height_cm BETWEEN 100 AND 250),
    weight_kg NUMERIC(4, 1) CHECK (weight_kg BETWEEN 30 AND 400),
    target_kg NUMERIC(4, 1) CHECK (target_kg BETWEEN 30 AND 400),
    activity NUMERIC(2, 1) CHECK (activity IN (1.4, 1.6, 1.8, 2.0)),
    CHECK (num_nonnulls(sex, age, height_cm, weight_kg, target_kg, activity) IN (0, 6))
);

CREATE TABLE water (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    ml INTEGER NOT NULL CHECK (ml BETWEEN 1 AND 3000)
);

CREATE INDEX water_owner_day_idx ON water (owner, day, id);
