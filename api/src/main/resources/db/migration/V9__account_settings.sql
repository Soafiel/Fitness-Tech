ALTER TABLE accounts ADD COLUMN session_version BIGINT NOT NULL DEFAULT 0;

CREATE TABLE nickname_changes (
    owner BIGINT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    challenge UUID UNIQUE NOT NULL,
    nickname VARCHAR(20) NOT NULL,
    code_hash TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);

CREATE INDEX nickname_changes_expiry ON nickname_changes (sent_at);
