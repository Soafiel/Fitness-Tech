CREATE TABLE measurements (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    kind VARCHAR(12) NOT NULL CHECK (kind IN ('arm', 'waist', 'chest', 'hips', 'thigh', 'calf')),
    cm NUMERIC(4, 1) NOT NULL CHECK (cm BETWEEN 1 AND 400),
    UNIQUE (owner, day, kind)
);
