CREATE INDEX sets_best_by_exercise ON training_sets (owner, lower(trim(exercise)), kg DESC, day, id);
