ALTER TABLE accounts ADD COLUMN nickname VARCHAR(20);
ALTER TABLE accounts ADD COLUMN nickname_key TEXT GENERATED ALWAYS AS (
    translate(nickname, 'ABCDEFGHIJKLMNOPQRSTUVWXYZĄĆĘŁŃÓŚŹŻ', 'abcdefghijklmnopqrstuvwxyząćęłńóśźż')
) STORED UNIQUE;

CREATE TABLE registrations (
    challenge UUID PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    nickname VARCHAR(20) NOT NULL,
    password_hash TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX registrations_sent_at ON registrations(sent_at);
