ALTER TABLE training_sets
    ADD COLUMN rir INTEGER CHECK (rir BETWEEN 0 AND 5),
    ADD COLUMN tested_max BOOLEAN NOT NULL DEFAULT FALSE,
    ADD CONSTRAINT training_sets_verified_single CHECK (
        NOT tested_max OR (reps = 1 AND COALESCE(rir, 0) = 0)
    );
