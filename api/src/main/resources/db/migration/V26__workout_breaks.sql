ALTER TABLE training_sets ADD COLUMN rest_mode VARCHAR(8) NOT NULL DEFAULT 'LIGHT'
    CHECK (rest_mode IN ('STILL', 'LIGHT', 'WALK'));
