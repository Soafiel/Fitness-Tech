ALTER TABLE registrations ADD COLUMN terms_version VARCHAR(24);
ALTER TABLE accounts ADD COLUMN terms_version VARCHAR(24), ADD COLUMN terms_at TIMESTAMPTZ;

CREATE TABLE journal_access (
    owner BIGINT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    version VARCHAR(24),
    accepted_at TIMESTAMPTZ,
    CHECK ((version IS NULL) = (accepted_at IS NULL))
);

INSERT INTO journal_access(owner) SELECT id FROM accounts;

ALTER TABLE daily_goals ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE plans ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE training_sets ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE water ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE weights ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE measurements ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE favorites ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE meals ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE recipes ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
ALTER TABLE schedule ADD FOREIGN KEY (owner) REFERENCES journal_access(owner) ON DELETE CASCADE;
