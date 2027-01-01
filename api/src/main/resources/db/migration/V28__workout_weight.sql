-- A historical session must not inherit a later weight or today's profile.
ALTER TABLE training_sets ADD COLUMN body_kg NUMERIC(5,2) CHECK (body_kg BETWEEN 30 AND 400);

CREATE FUNCTION workout_weight(account_id BIGINT, session_day DATE)
RETURNS NUMERIC LANGUAGE SQL STABLE AS $$
    SELECT coalesce(
        (SELECT kg FROM daily_movement WHERE owner = account_id AND day = session_day),
        (SELECT kg FROM weights WHERE owner = account_id AND day <= session_day
            AND kg BETWEEN 30 AND 400 ORDER BY day DESC, id DESC LIMIT 1))
$$;

UPDATE training_sets SET body_kg = workout_weight(owner, day);

-- Use the same movement aliases as the local calculator, including Polish spellings.
CREATE FUNCTION bodyweight_exercise(label TEXT) RETURNS BOOLEAN LANGUAGE SQL STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM exercise_energy
        WHERE code IN ('pushup', 'pullup', 'lunge', 'crunch', 'air-squat', 'burpee')
            AND (profile->'names') ? trim(regexp_replace(
                lower(translate(label, 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ', 'acelnoszzACELNOSZZ')),
                '[^a-z0-9]+', ' ', 'g'))
    )
$$;
