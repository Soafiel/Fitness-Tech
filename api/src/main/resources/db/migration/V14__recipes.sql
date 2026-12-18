CREATE TABLE recipes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    portions INTEGER NOT NULL CHECK (portions BETWEEN 1 AND 100),
    yield_grams NUMERIC(8, 2) NOT NULL CHECK (yield_grams BETWEEN portions AND 10000 * portions),
    ingredients JSONB NOT NULL CHECK (jsonb_array_length(ingredients) BETWEEN 1 AND 50)
);

CREATE INDEX recipes_owner_idx ON recipes (owner, id);
