package pl.journal;

import java.time.DayOfWeek;
import java.time.LocalDate;
import jakarta.validation.constraints.Pattern;
import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

import pl.journal.TimelineController.Booking;
import pl.journal.TimelineController.Weight;
import pl.journal.TrainingController.Entry;

@RestController
class OverviewController {
    private final JdbcClient db;
    private final GoalsController goals;
    private final PlanController plans;

    OverviewController(JdbcClient db, GoalsController goals, PlanController plans) {
        this.db = db;
        this.goals = goals;
        this.plans = plans;
    }

    record Start(GoalsController.Goals goals, List<PlanController.Plan> plans) {
    }

    record Daily(LocalDate day, long workouts, long sets) {
    }

    record Overview(List<Daily> week, Entry best, List<Weight> weights, List<Booking> schedule) {
    }

    record Achievements(List<Entry> records, long sets, long days, long mealDays, long weights) {
    }

    @GetMapping("/api/start")
    Start start(@SessionAttribute long owner) {
        return new Start(goals.read(owner), plans.list(owner));
    }

    private List<Entry> best(long owner, LocalDate day, boolean latest) {
        String order = latest ? " ORDER BY day DESC, id DESC LIMIT 1" : " ORDER BY day, id";
        return db.sql("""
                SELECT * FROM (
                    SELECT DISTINCT ON (lower(trim(exercise))) %s
                    FROM training_sets WHERE owner = ? AND day <= ? AND NOT bodyweight_exercise(exercise)
                    ORDER BY lower(trim(exercise)), kg DESC, day, id
                ) records
                """.formatted(TrainingController.COLUMNS) + order).params(owner, day).query(Entry.class).list();
    }

    @GetMapping("/api/overview")
    Overview overview(@SessionAttribute long owner, @RequestParam LocalDate day) {
        var week = counts(owner, day.with(DayOfWeek.MONDAY), day);
        var weights = db.sql("SELECT id, day, kg FROM weights WHERE owner = ? AND day <= ? ORDER BY day DESC LIMIT 1")
                .params(owner, day).query(Weight.class).list();
        var schedule = db.sql("SELECT id, day, plan_id FROM schedule WHERE owner = ? AND day = ? ORDER BY id")
                .params(owner, day).query(Booking.class).list();
        return new Overview(week, best(owner, day, true).stream().findFirst().orElse(null), weights, schedule);
    }

    @GetMapping("/api/achievements")
    Achievements achievements(@SessionAttribute long owner) {
        var records = best(owner, LocalDate.of(9999, 12, 31), false);
        return db.sql("""
                SELECT count(*) AS sets, count(DISTINCT day) AS days,
                    (SELECT count(DISTINCT day) FROM meals WHERE owner = ?) AS meals,
                    (SELECT count(*) FROM weights WHERE owner = ?) AS weights
                FROM training_sets WHERE owner = ?
                """).params(owner, owner, owner).query((row, i) -> new Achievements(records, row.getLong("sets"),
                        row.getLong("days"), row.getLong("meals"), row.getLong("weights"))).single();
    }

    @GetMapping("/api/activity")
    List<Daily> activity(@SessionAttribute long owner, @RequestParam LocalDate end) {
        return counts(owner, end.minusDays(90), end);
    }

    @GetMapping("/api/workout-days")
    List<LocalDate> workoutDays(@SessionAttribute long owner, @RequestParam LocalDate end,
            @RequestParam(required = false) @Pattern(regexp = TrainingController.TYPES) String workoutType) {
        String filter = workoutType == null ? "" : " AND workout_type = ?";
        var query = db.sql("SELECT DISTINCT day FROM training_sets WHERE owner = ? AND day <= ?"
                + filter + " ORDER BY day DESC LIMIT 9").params(owner, end);
        if (workoutType != null) query.param(workoutType);
        return query.query(LocalDate.class).list();
    }

    private List<Daily> counts(long owner, LocalDate first, LocalDate end) {
        return db.sql("""
                SELECT day, count(DISTINCT workout_id) + max((workout_id IS NULL)::int) AS workouts,
                    count(*) AS sets FROM training_sets WHERE owner = ? AND day BETWEEN ? AND ?
                GROUP BY day ORDER BY day
                """).params(owner, first, end).query(Daily.class).list();
    }
}
