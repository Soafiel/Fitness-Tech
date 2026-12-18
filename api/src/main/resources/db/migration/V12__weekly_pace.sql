ALTER TABLE daily_goals
    ADD COLUMN weekly_grams INTEGER,
    ADD COLUMN pace_start DATE,
    ADD CONSTRAINT weekly_pace_valid CHECK (
        (weekly_grams IS NULL AND pace_start IS NULL)
        OR (weekly_grams IS NOT NULL AND pace_start IS NOT NULL
            AND target_kg IS NOT NULL AND weight_kg IS NOT NULL
            AND weekly_grams % 50 = 0 AND weekly_grams >= 100
            AND ((target_kg < weight_kg AND weekly_grams <= 500)
                OR (target_kg > weight_kg AND weekly_grams <= 400)))
    );
