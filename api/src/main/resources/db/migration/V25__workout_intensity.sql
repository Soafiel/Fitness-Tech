ALTER TABLE plans ADD COLUMN vigorous BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE training_sets ADD COLUMN vigorous BOOLEAN NOT NULL DEFAULT FALSE;

-- RDL uses the deadlift category as a proxy (Compendium 02052).
UPDATE exercise_energy SET profile = $compound$
{"code":"compound","names":["przysiad","przysiady","przysiad ze sztanga","martwy ciag","martwy ciag klasyczny","squat","barbell squat","back squat","deadlift","siad","siady","siady ze sztanga","przysiady ze sztanga","przysiad tylni","przysiad przedni","przysiad ze sztanga na plecach","front squat","squats","rdl","rdl ze sztanga","rdl z hantlami","martwy ciag rumunski","rumunski martwy ciag","martwy ciag rumunski ze sztanga","rumunski martwy ciag ze sztanga","rumunski martwy ciag z hantlami","romanian deadlift","romanian deadlifts","romanian deadlift rdl","barbell romanian deadlift","dumbbell romanian deadlift","rumunski martwy ciag rdl","martwy ciag rumunski rdl","rdl rumunski martwy ciag","rdl martwy ciag rumunski"],"met":5.0}
$compound$::jsonb WHERE code = 'compound';
