-- Reis et al., PLOS ONE, 2017, tables 1 and 2, CC BY 4.0
-- https://doi.org/10.1371/journal.pone.0181311
-- Mean gross kcal/min at 12, 16, 20, 24 and 80% 1RM, then minutes and reps at 80%.
-- MET defaults: 2024 Adult Compendium, codes 02052 and 02054.
CREATE TABLE exercise_energy (
    code TEXT PRIMARY KEY,
    profile JSONB NOT NULL CHECK (profile->>'code' = code AND jsonb_typeof(profile->'names') = 'array')
);

INSERT INTO exercise_energy (code, profile)
SELECT item->>'code', item FROM jsonb_array_elements($profiles$
[
  {"code":"bench","names":["wyciskanie na lawce","wyciskanie na lawce poziomej","wyciskanie sztangi","wyciskanie sztangi lezac","wyciskanie sztangi na lawce poziomej","wyciskanie lezac","wyciskanie na plaskiej","wyciskanie sztangi na lawce plaskiej","wyciskanie na lawce plaskiej","wyciskanie sztangi na lawce","bench press","barbell bench press","flat bench press"],"rates":[3.99,4.07,4.67,4.83,11.41],"minutes":0.44,"reps":8.64},
  {"code":"incline","names":["wyciskanie na skosie dodatnim","wyciskanie na skosie","wyciskanie sztangi na skosie dodatnim","wyciskanie na lawce skosnej","wyciskanie na lawce skosnej 45","incline bench press","inclined bench press"],"rates":[5.21,5.65,5.91,6.52,16.77],"minutes":0.73,"reps":11.00},
  {"code":"half-squat","names":["polprzysiad","polprzysiady","polprzysiad ze sztanga","half squat","half squats"],"rates":[10.06,10.78,11.70,11.90,35.94],"minutes":0.47,"reps":11.55},
  {"code":"leg-press","names":["suwnica","wypychanie nogami","wypychanie na suwnicy","wypychanie nogami na suwnicy","wyciskanie nogami na suwnicy","wyciskanie nogami","leg press","leg press 45"],"rates":[5.02,5.91,6.74,7.32,19.86],"minutes":0.94,"reps":14.11},
  {"code":"leg-extension","names":["prostowanie nog","prostowanie nog na maszynie","prostowanie nog siedzac","prostowanie podudzi","leg extension","leg extensions"],"rates":[6.51,7.82,8.31,8.92,25.70],"minutes":0.55,"reps":8.00},
  {"code":"pulldown","names":["sciaganie drazka","sciaganie drazka wyciagu gornego","sciaganie drazka do klatki","sciaganie drazka wyciagu gornego do klatki","lat pulldown","lat pull down"],"rates":[3.39,3.35,4.03,4.51,9.58],"minutes":0.50,"reps":11.09},
  {"code":"curl","names":["uginanie ramion","uginanie ramion ze sztanga","uginanie na biceps","uginanie przedramion","biceps curl","arm curl","bicep curl","barbell curl"],"rates":[2.68,3.15,3.42,3.87,8.53],"minutes":0.85,"reps":12.70},
  {"code":"triceps","names":["prostowanie ramion","prostowanie przedramion","prostowanie ramion na wyciagu","prostowanie przedramion na wyciagu","triceps extension","tricep extension","triceps pushdown"],"rates":[3.27,3.47,4.31,4.83,10.86],"minutes":0.48,"reps":11.55},
  {"code":"compound","names":["przysiad","przysiady","przysiad ze sztanga","martwy ciag","martwy ciag klasyczny","squat","barbell squat","back squat","deadlift"],"met":5.0},
  {"code":"default","names":[],"met":3.5}
]
$profiles$::jsonb) AS item;

CREATE INDEX training_tested_energy ON training_sets (owner, lower(trim(exercise)), day DESC, kg DESC)
    WHERE tested_max;
