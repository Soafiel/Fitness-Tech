ALTER TABLE training_sets
    ADD COLUMN workout_id UUID,
    ADD COLUMN duration_seconds INTEGER CHECK (duration_seconds IS NULL OR (duration_seconds >= 0 AND workout_id IS NOT NULL));

CREATE INDEX sets_workout ON training_sets (owner, workout_id) WHERE workout_id IS NOT NULL;
