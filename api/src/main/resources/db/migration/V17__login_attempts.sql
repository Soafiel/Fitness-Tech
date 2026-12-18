CREATE TABLE login_attempts (
    owner BIGINT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 6)
);
