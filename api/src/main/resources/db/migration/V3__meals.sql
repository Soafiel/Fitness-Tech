CREATE TABLE meals (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner BIGINT NOT NULL REFERENCES accounts ON DELETE CASCADE,
    day DATE NOT NULL,
    name VARCHAR(100) NOT NULL,
    grams DOUBLE PRECISION NOT NULL CHECK (grams BETWEEN 1 AND 10000),
    calories DOUBLE PRECISION NOT NULL CHECK (calories BETWEEN 0 AND 50000),
    source VARCHAR(10) NOT NULL CHECK (source IN ('manual', 'barcode', 'ai'))
);

CREATE INDEX meals_owner_date ON meals (owner, day, id);
