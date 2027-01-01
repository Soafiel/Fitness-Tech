package pl.journal;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonUnwrapped;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/sets")
class TrainingController {
    static final String LEVELS = "low|regular|high|peak";

    // Previous mobile builds and exported plans only carried a boolean.
    static String level(String intensity, boolean vigorous) {
        return intensity != null ? intensity : vigorous ? "high" : "regular";
    }

    static boolean high(String intensity) {
        return "high".equals(intensity) || "peak".equals(intensity);
    }

    static final String BREAKS = "STILL|LIGHT|WALK";
    static final String TYPES = "FBW|UPPER|LOWER|PUSH|PULL|LEGS|OTHER";
    private final JdbcClient db;

    TrainingController(JdbcClient db) {
        this.db = db;
    }

    record Entry(long id, @NotNull LocalDate day, @NotBlank @Size(max = 80) String exercise,
            @DecimalMin("0.1") @Max(1000) double kg, @Min(1) @Max(100) int reps, @Min(1) @Max(5) Integer fatigue,
            @Min(0) @Max(5) Integer rir, boolean testedMax, UUID workoutId, Integer durationSeconds,
            @Pattern(regexp = TYPES) String workoutType, boolean vigorous,
            @Pattern(regexp = BREAKS) String restMode, @Pattern(regexp = LEVELS) String intensity,
            @Min(30) @Max(400) Double bodyKg) {
        Entry {
            intensity = level(intensity, vigorous);
            vigorous = high(intensity);
        }

        int effective() {
            return reps + (rir == null ? 0 : rir);
        }

        @AssertTrue
        @JsonIgnore
        public boolean isValidMax() {
            return !testedMax || (reps == 1 && (rir == null || rir == 0));
        }
    }

    static final String COLUMNS = "id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds, workout_type, intensity IN ('high', 'peak') AS vigorous, rest_mode, intensity, body_kg";
    static final String SELECT = "SELECT " + COLUMNS + " FROM training_sets";

    @GetMapping
    List<Entry> list(@SessionAttribute long owner, HistoryPage page, @RequestParam(required = false) String exercise,
            @RequestParam(required = false) @Pattern(regexp = TYPES) String workoutType) {
        String filter = exercise == null ? "" : " AND lower(trim(exercise)) = lower(trim(:exercise))";
        if (workoutType != null) filter += " AND workout_type = :workoutType";
        var query = page.bind(db.sql(SELECT + HistoryPage.RANGE + filter + HistoryPage.ORDER), owner);
        if (exercise != null) {
            if (exercise.isBlank() || exercise.length() > 80) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            query.param("exercise", exercise);
        }
        if (workoutType != null) query.param("workoutType", workoutType);
        return query.query(Entry.class).list();
    }

    @GetMapping("/exercises")
    List<Entry> exercises(@SessionAttribute long owner, @RequestParam(required = false) LocalDate before) {
        String filter = before == null ? "" : " AND day < ? AND NOT tested_max";
        var query = db.sql("SELECT DISTINCT ON (lower(trim(exercise))) " + COLUMNS
                + " FROM training_sets WHERE owner = ?" + filter
                + " ORDER BY lower(trim(exercise)), day DESC, id DESC").param(owner);
        if (before != null) {
            query.param(before);
        }
        return query.query(Entry.class).list();
    }

    @GetMapping("/records")
    List<StrengthRecords.Best> records(@SessionAttribute long owner) {
        var groups = db.sql(SELECT + " WHERE owner = ? AND NOT bodyweight_exercise(exercise) ORDER BY day, id").param(owner).query(Entry.class)
                .list().stream().collect(Collectors.groupingBy(
                item -> item.exercise().strip().toLowerCase(Locale.ROOT), TreeMap::new, Collectors.toList()));
        return groups.values().stream().map(StrengthRecords::summarize).toList();
    }

    record Logged(@JsonUnwrapped Entry entry, StrengthRecords.Method method) {
    }

    @PostMapping
    @Transactional
    Logged create(@SessionAttribute long owner, @Valid @RequestBody Entry entry) {
        if (entry.workoutId() != null) {
            boolean conflict = db.sql("""
                    SELECT EXISTS(SELECT 1 FROM training_sets WHERE owner = ? AND day = ?
                        AND workout_id = ? AND (workout_type IS DISTINCT FROM ? OR intensity <> ? OR rest_mode <> coalesce(?, 'LIGHT')))
                    """).params(owner, entry.day(), entry.workoutId(), entry.workoutType(), entry.intensity(), entry.restMode()).query(Boolean.class).single();
            if (conflict) throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var saved = insert(owner, entry, null);
        var history = db.sql(SELECT + """
                 WHERE owner = ? AND lower(trim(exercise)) = lower(trim(?))
                ORDER BY day DESC, id DESC LIMIT 5000
                """).params(owner, saved.exercise()).query(Entry.class).list();
        return new Logged(saved, StrengthRecords.summarize(history.reversed()).method());
    }

    Entry insert(long owner, Entry entry, Integer seconds) {
        return db.sql("""
                INSERT INTO training_sets(owner, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds, workout_type, intensity, rest_mode, body_kg)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, coalesce(?, 'LIGHT'), coalesce(?, workout_weight(?, ?)))
                RETURNING id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds, workout_type, intensity IN ('high', 'peak') AS vigorous, rest_mode, intensity, body_kg
                """).params(owner, entry.day(), entry.exercise().strip(), entry.kg(), entry.reps(), entry.fatigue(),
                        entry.rir(), entry.testedMax(), entry.workoutId(), seconds, entry.workoutType(), entry.intensity(), entry.restMode(),
                        entry.bodyKg(), owner, entry.day())
                .query(Entry.class).single();
    }

    record Settings(@NotNull LocalDate day, @NotNull UUID workoutId,
            @Pattern(regexp = TYPES) String workoutType, @NotNull Boolean vigorous,
            @Pattern(regexp = BREAKS) String restMode, @Min(0) @Max(86400) Integer seconds,
            @Pattern(regexp = LEVELS) String intensity) {
        Settings {
            if (intensity != null) vigorous = high(intensity);
            intensity = level(intensity, Boolean.TRUE.equals(vigorous));
        }
    }

    @PutMapping("/workout")
    void settings(@SessionAttribute long owner, @Valid @RequestBody Settings input) {
        int count = db.sql("""
                UPDATE training_sets SET workout_type = ?, intensity = ?,
                    rest_mode = coalesce(?, rest_mode), duration_seconds = coalesce(?, duration_seconds)
                WHERE owner = ? AND day = ? AND workout_id = ?
                """).params(input.workoutType(), input.intensity(), input.restMode(), input.seconds(),
                        owner, input.day(), input.workoutId()).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Finish(@NotNull UUID workoutId, @NotNull LocalDate day, @NotNull @Max(86400) Integer seconds, @Min(30) @Max(400) Double bodyKg) {
    }

    record RecordLoad(String exercise, double kg, double previous) {}

    @Transactional
    @PostMapping("/finish")
    List<RecordLoad> finish(@SessionAttribute long owner, @Valid @RequestBody Finish input) {
        int count = db.sql("""
                UPDATE training_sets SET duration_seconds = ?, body_kg = coalesce(?, body_kg, workout_weight(owner, day))
                WHERE owner = ? AND workout_id = ? AND day = ?
                """).params(input.seconds(), input.bodyKg(), owner, input.workoutId(), input.day()).update();
        if (count == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        // Compare with earlier sessions only. Multiple sets cannot create multiple records.
        return db.sql("""
                WITH current_session AS (
                    SELECT lower(trim(exercise)) AS name, min(exercise) AS exercise, max(kg) AS kg, min(id) AS first_id
                    FROM training_sets WHERE owner = :owner AND day = :day AND workout_id = :id
                    AND NOT bodyweight_exercise(exercise)
                    GROUP BY lower(trim(exercise))
                )
                SELECT s.exercise, s.kg, max(t.kg) AS previous
                FROM current_session s JOIN training_sets t ON lower(trim(t.exercise)) = s.name
                WHERE t.owner = :owner AND (t.day < :day OR (t.day = :day AND t.id < s.first_id))
                GROUP BY s.exercise, s.kg HAVING s.kg > max(t.kg) ORDER BY s.exercise
                """).param("owner", owner).param("id", input.workoutId()).param("day", input.day())
                .query(RecordLoad.class).list();
    }

    @PutMapping("/{id}")
    Entry edit(@SessionAttribute long owner, @PathVariable long id, @Valid @RequestBody Entry entry) {
        return db.sql("""
                UPDATE training_sets SET day = ?, exercise = ?, kg = ?, reps = ?, fatigue = ?, rir = ?, tested_max =
                ?
                WHERE owner = ? AND id = ?
                RETURNING id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds, workout_type, intensity IN ('high', 'peak') AS vigorous, rest_mode, intensity, body_kg
                """).params(entry.day(), entry.exercise().strip(), entry.kg(), entry.reps(), entry.fatigue(),
                        entry.rir(), entry.testedMax(), owner, id)
                .query(Entry.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @DeleteMapping("/{id}")
    void delete(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM training_sets WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
