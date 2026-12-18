package pl.journal;

import java.time.LocalDate;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;

import com.fasterxml.jackson.annotation.JsonIgnore;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

@RestController
@RequestMapping("/api/goals")
class GoalsController {
    private final JdbcClient db;

    GoalsController(JdbcClient db) {
        this.db = db;
    }

    record BodyData(@NotNull @Pattern(regexp = "female|male") String sex, @Min(19) @Max(78) int age,
            @Min(100) @Max(250) @Digits(integer = 3, fraction = 1) double heightCm,
            @Min(30) @Max(400) @Digits(integer = 3, fraction = 1) double weightKg,
            @Min(30) @Max(400) @Digits(integer = 3, fraction = 1) double targetKg, double activity,
            Integer weeklyGrams, LocalDate paceStart) {
        @AssertTrue
        @JsonIgnore
        public boolean isPaceValid() {
            if (weeklyGrams == null) {
                return paceStart == null;
            }
            return paceStart != null && paceStart.getYear() >= 1900 && paceStart.getYear() <= 9999
                    && targetKg != weightKg && weeklyGrams >= 100 && weeklyGrams % 50 == 0
                    && weeklyGrams <= (targetKg < weightKg ? 500 : 400);
        }

        @AssertTrue
        @JsonIgnore
        public boolean isActivityValid() {
            return activity == 1.4 || activity == 1.6 || activity == 1.8 || activity == 2;
        }
    }

    record Goals(@Min(100) @Max(6000) int waterMl, @Valid BodyData body) {
    }

    @GetMapping
    Goals read(@SessionAttribute long owner) {
        return db.sql("""
                SELECT water_ml, sex, age, height_cm, weight_kg, target_kg, activity, weekly_grams, pace_start
                FROM daily_goals WHERE owner = ?
                """).param(owner).query((row, index) -> new Goals(row.getInt("water_ml"),
                        row.getString("sex") == null ? null : new BodyData(row.getString("sex"), row.getInt("age"),
                                row.getDouble("height_cm"), row.getDouble("weight_kg"), row.getDouble("target_kg"),
                                row.getDouble("activity"), row.getObject("weekly_grams", Integer.class),
                                row.getObject("pace_start", LocalDate.class))))
                .optional().orElse(new Goals(2000, null));
    }

    @PostMapping
    Goals save(@SessionAttribute long owner, @Valid @RequestBody Goals goals) {
        BodyData body = goals.body();
        db.sql("""
                INSERT INTO daily_goals (owner, water_ml, sex, age, height_cm, weight_kg, target_kg, activity,
                    weekly_grams, pace_start)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (owner) DO UPDATE SET water_ml = EXCLUDED.water_ml, sex = EXCLUDED.sex,
                    age = EXCLUDED.age, height_cm = EXCLUDED.height_cm, weight_kg = EXCLUDED.weight_kg,
                    target_kg = EXCLUDED.target_kg, activity = EXCLUDED.activity,
                    weekly_grams = EXCLUDED.weekly_grams, pace_start = EXCLUDED.pace_start
                """).params(owner, goals.waterMl(), body == null ? null : body.sex(), body == null ? null : body.age(),
                        body == null ? null : body.heightCm(), body == null ? null : body.weightKg(),
                        body == null ? null : body.targetKg(), body == null ? null : body.activity(),
                        body == null ? null : body.weeklyGrams(), body == null ? null : body.paceStart())
                .update();
        return goals;
    }
}
