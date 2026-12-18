CREATE INDEX sets_exercise_history ON training_sets (owner, lower(trim(exercise)), day DESC, id DESC);
CREATE INDEX meals_recent_codes ON meals (owner, barcode, id DESC) WHERE barcode IS NOT NULL;
