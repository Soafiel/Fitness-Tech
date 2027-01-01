package pl.journal;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/plans")
class PlanController {
    private final JdbcClient db;

    PlanController(JdbcClient db) {
        this.db = db;
    }

    record Exercise(@NotBlank @Size(max = 80) String exercise, @Min(1) @Max(20) int sets,
            @Min(1) @Max(100) int reps, @DecimalMin("0.1") @Max(1000) double kg) {
    }

    record Plan(long id, @NotBlank @Size(max = 80) String name,
            @NotNull @Size(min = 1, max = 30) List<@NotNull @Valid Exercise> exercises,
            @Pattern(regexp = TrainingController.TYPES) String workoutType, boolean vigorous,
            @Pattern(regexp = TrainingController.LEVELS) String intensity) {
        Plan {
            intensity = TrainingController.level(intensity, vigorous);
            vigorous = TrainingController.high(intensity);
        }
    }

    @GetMapping
    List<Plan> list(@SessionAttribute long owner) {
        Map<Long, Plan> plans = new LinkedHashMap<>();
        db.sql("""
                SELECT p.id, p.name, p.workout_type, p.intensity, e.exercise, e.sets, e.reps, e.kg
                FROM plans p JOIN exercises e ON e.plan_id = p.id
                WHERE p.owner = ? ORDER BY p.id DESC, e.id
                """).param(owner).query((RowCallbackHandler) row -> {
                    long id = row.getLong("id");
                    String name = row.getString("name");
                    String type = row.getString("workout_type");
                    String intensity = row.getString("intensity");
                    Plan plan = plans.computeIfAbsent(id, key -> new Plan(key, name, new ArrayList<>(), type, TrainingController.high(intensity), intensity));
                    plan.exercises().add(new Exercise(row.getString("exercise"), row.getInt("sets"),
                            row.getInt("reps"), row.getDouble("kg")));
                });
        return List.copyOf(plans.values());
    }

    @PostMapping
    @Transactional
    Plan create(@SessionAttribute long owner, @RequestBody @Valid Plan plan) {
        long id = db.sql("INSERT INTO plans(owner, name, workout_type, intensity) VALUES (?, ?, ?, ?) RETURNING id")
                .params(owner, plan.name(), plan.workoutType(), plan.intensity()).query(Long.class).single();
        return saveExercises(id, plan);
    }

    @PutMapping("/{id}")
    @Transactional
    Plan update(@SessionAttribute long owner, @PathVariable long id, @RequestBody @Valid Plan plan) {
        if (db.sql("UPDATE plans SET name = ?, workout_type = ?, intensity = ? WHERE owner = ? AND id = ?")
                .params(plan.name(), plan.workoutType(), plan.intensity(), owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        db.sql("DELETE FROM exercises WHERE plan_id = ?").param(id).update();
        return saveExercises(id, plan);
    }

    private Plan saveExercises(long id, Plan plan) {
        for (Exercise item : plan.exercises()) {
            db.sql("INSERT INTO exercises(plan_id, exercise, sets, reps, kg) VALUES (?, ?, ?, ?, ?)")
                    .params(id, item.exercise(), item.sets(), item.reps(), item.kg()).update();
        }
        return new Plan(id, plan.name(), plan.exercises(), plan.workoutType(), plan.vigorous(), plan.intensity());
    }

    @DeleteMapping("/{id}")
    void delete(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM plans WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
