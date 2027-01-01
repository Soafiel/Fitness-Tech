ALTER TABLE plans ADD COLUMN workout_type VARCHAR(12)
    CHECK (workout_type IN ('FBW', 'UPPER', 'LOWER', 'PUSH', 'PULL', 'LEGS', 'OTHER'));

ALTER TABLE training_sets ADD COLUMN workout_type VARCHAR(12)
    CHECK (workout_type IN ('FBW', 'UPPER', 'LOWER', 'PUSH', 'PULL', 'LEGS', 'OTHER'));

CREATE INDEX sets_type_day ON training_sets (owner, workout_type, day DESC)
    WHERE workout_type IS NOT NULL;
