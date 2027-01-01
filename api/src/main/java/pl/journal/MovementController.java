package pl.journal;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/movement")
class MovementController {
    private final JdbcClient db;

    MovementController(JdbcClient db) {
        this.db = db;
    }

    record Movement(@NotNull LocalDate day, @Min(0) @Max(200000) Integer steps,
            @Min(0) int excluded, @Min(30) @Max(400) Double kg, @Min(0) @Max(1440) Integer minutes,
            @NotNull @Pattern(regexp = TrainingController.LEVELS) String intensity) {
        @AssertTrue
        public boolean isWithinSteps() {
            return excluded <= (steps == null ? 0 : steps);
        }
    }

    record Week(List<Movement> days, List<TrainingController.Entry> prior) {}

    @GetMapping
    Week week(@SessionAttribute long owner, @RequestParam LocalDate day) {
        var monday = day.with(DayOfWeek.MONDAY);
        var days = db.sql("""
                SELECT day, steps, excluded, kg, minutes, intensity FROM daily_movement
                WHERE owner = ? AND day BETWEEN ? AND ? ORDER BY day
                """).params(owner, monday, day).query(Movement.class).list();
        var prior = db.sql(TrainingController.SELECT + " WHERE owner = ? AND day >= ? AND day < ? ORDER BY day, id")
                .params(owner, monday, day).query(TrainingController.Entry.class).list();
        return new Week(days, prior);
    }

    @PutMapping
    void save(@SessionAttribute long owner, @Valid @RequestBody Movement input) {
        db.sql("""
                INSERT INTO daily_movement(owner, day, steps, excluded, kg, minutes, intensity)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (owner, day) DO UPDATE SET steps = excluded.steps, excluded = excluded.excluded,
                    kg = excluded.kg, minutes = excluded.minutes, intensity = excluded.intensity
                """).params(owner, input.day(), input.steps(), input.excluded(), input.kg(), input.minutes(), input.intensity()).update();
    }

    @DeleteMapping
    void remove(@SessionAttribute long owner, @RequestParam LocalDate day) {
        db.sql("DELETE FROM daily_movement WHERE owner = ? AND day = ?").params(owner, day).update();
    }
}
