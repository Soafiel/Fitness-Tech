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
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/sets")
class TrainingController {
    private final JdbcClient db;

    TrainingController(JdbcClient db) {
        this.db = db;
    }

    record Entry(long id, @NotNull LocalDate day, @NotBlank @Size(max = 80) String exercise,
            @DecimalMin("0.1") @Max(1000) double kg, @Min(1) @Max(100) int reps, @Min(1) @Max(5) Integer fatigue,
            @Min(0) @Max(5) Integer rir, boolean testedMax, UUID workoutId, Integer durationSeconds) {
        int effective() {
            return reps + (rir == null ? 0 : rir);
        }

        @AssertTrue
        @JsonIgnore
        public boolean isValidMax() {
            return !testedMax || (reps == 1 && (rir == null || rir == 0));
        }
    }

    static final String COLUMNS = "id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds";
    static final String SELECT = "SELECT " + COLUMNS + " FROM training_sets";

    @GetMapping
    List<Entry> list(@SessionAttribute long owner, HistoryPage page, @RequestParam(required = false) String exercise) {
        String filter = exercise == null ? "" : " AND lower(trim(exercise)) = lower(trim(:exercise))";
        var query = page.bind(db.sql(SELECT + HistoryPage.RANGE + filter + HistoryPage.ORDER), owner);
        if (exercise != null) {
            if (exercise.isBlank() || exercise.length() > 80) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            query.param("exercise", exercise);
        }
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
        var groups = db.sql(SELECT + " WHERE owner = ? ORDER BY day, id").param(owner).query(Entry.class)
                .list().stream().collect(Collectors.groupingBy(
                item -> item.exercise().strip().toLowerCase(Locale.ROOT), TreeMap::new, Collectors.toList()));
        return groups.values().stream().map(StrengthRecords::summarize).toList();
    }

    record Logged(@JsonUnwrapped Entry entry, StrengthRecords.Method method) {
    }

    @PostMapping
    @Transactional
    Logged create(@SessionAttribute long owner, @Valid @RequestBody Entry entry) {
        var saved = insert(owner, entry, null);
        var history = db.sql(SELECT + """
                 WHERE owner = ? AND lower(trim(exercise)) = lower(trim(?))
                ORDER BY day DESC, id DESC LIMIT 5000
                """).params(owner, saved.exercise()).query(Entry.class).list();
        return new Logged(saved, StrengthRecords.summarize(history.reversed()).method());
    }

    Entry insert(long owner, Entry entry, Integer seconds) {
        return db.sql("""
                INSERT INTO training_sets(owner, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds
                """).params(owner, entry.day(), entry.exercise().strip(), entry.kg(), entry.reps(), entry.fatigue(),
                        entry.rir(), entry.testedMax(), entry.workoutId(), seconds)
                .query(Entry.class).single();
    }

    record Finish(@NotNull UUID workoutId, @NotNull LocalDate day, @NotNull @Min(0) Integer seconds) {
    }

    @PostMapping("/finish")
    void finish(@SessionAttribute long owner, @Valid @RequestBody Finish input) {
        int count = db.sql("""
                UPDATE training_sets SET duration_seconds = ?
                WHERE owner = ? AND workout_id = ? AND day = ?
                """).params(input.seconds(), owner, input.workoutId(), input.day()).update();
        if (count == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @PutMapping("/{id}")
    Entry edit(@SessionAttribute long owner, @PathVariable long id, @Valid @RequestBody Entry entry) {
        return db.sql("""
                UPDATE training_sets SET day = ?, exercise = ?, kg = ?, reps = ?, fatigue = ?, rir = ?, tested_max =
                ?
                WHERE owner = ? AND id = ?
                RETURNING id, day, exercise, kg, reps, fatigue, rir, tested_max, workout_id, duration_seconds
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
