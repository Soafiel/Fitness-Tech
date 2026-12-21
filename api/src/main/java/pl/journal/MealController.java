package pl.journal;

import java.time.LocalDate;
import java.util.List;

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
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/meals")
class MealController {
    private final JdbcClient db;

    MealController(JdbcClient db) {
        this.db = db;
    }

    record Meal(long id, @NotNull LocalDate day, @NotBlank @Size(max = 100) String name,
            @Min(1) @Max(10000) double grams, @NotNull @Min(0) @Max(50000) Double calories,
            @NotNull @Pattern(regexp = "manual|barcode|ai|catalog") String source,
            @Pattern(regexp = "g|ml") String unit, @Min(0) @Max(10000) Double protein,
            @Min(0) @Max(10000) Double carbs, @Min(0) @Max(10000) Double fat,
            @Min(0) @Max(10000) Double sugars, @Min(0) @Max(10000) Double fiber,
            @Min(0) @Max(10000) Double saturatedFat, @Pattern(regexp = "[0-9]{8}|[0-9]{12,14}") String barcode,
            @Pattern(regexp = "breakfast|brunch|lunch|snack|dinner") String category,
            @Pattern(regexp = "([01][0-9]|2[0-3]):[0-5][0-9]") String eatenAt) {
        Meal {
            if (unit == null) {
                unit = "g";
            }
        }
    }

    private static final String COLUMNS = """
            id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
            saturated_fat, barcode, category, eaten_at
            """;

    @GetMapping
    List<Meal> list(@SessionAttribute long owner, HistoryPage page) {
        return page.bind(db.sql("SELECT " + COLUMNS + " FROM meals" + HistoryPage.RANGE + HistoryPage.ORDER), owner)
                .query(Meal.class).list();
    }

    @GetMapping("/recent")
    List<Meal> recent(@SessionAttribute long owner) {
        return db.sql("SELECT " + COLUMNS + """
                FROM meals WHERE owner = ? AND id IN (
                    SELECT max(id) FROM meals WHERE owner = ? AND barcode IS NOT NULL
                    GROUP BY barcode ORDER BY max(id) DESC LIMIT 8
                ) ORDER BY id DESC
                """).params(owner, owner).query(Meal.class).list();
    }

    @PostMapping
    Meal create(@SessionAttribute long owner, @Valid @RequestBody Meal meal) {
        return db.sql("""
                INSERT INTO meals(owner, day, name, grams, calories, source, unit, protein, carbs, fat,
                    sugars, fiber, saturated_fat, barcode, category, eaten_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                    saturated_fat, barcode, category, eaten_at
                """).params(owner, meal.day(), meal.name(), meal.grams(), meal.calories(), meal.source(),
                        meal.unit(), meal.protein(), meal.carbs(), meal.fat(), meal.sugars(), meal.fiber(),
                        meal.saturatedFat(), meal.barcode(), meal.category(), meal.eatenAt())
                .query(Meal.class).single();
    }

    @PutMapping("/{id}")
    Meal edit(@SessionAttribute long owner, @PathVariable long id, @Valid @RequestBody Meal meal) {
        return db.sql("""
                UPDATE meals SET day = ?, name = ?, grams = ?, calories = ?, source = ?, unit = ?, protein = ?,
                carbs = ?, fat = ?, sugars = ?, fiber = ?, saturated_fat = ?, barcode = ?, category
                = ?, eaten_at = ?
                WHERE owner = ? AND id = ?
                RETURNING id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                saturated_fat, barcode, category, eaten_at
                """).params(meal.day(), meal.name(), meal.grams(), meal.calories(), meal.source(),
                        meal.unit(), meal.protein(), meal.carbs(), meal.fat(), meal.sugars(), meal.fiber(),
                        meal.saturatedFat(), meal.barcode(), meal.category(), meal.eatenAt(), owner, id)
                .query(Meal.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping("/favorites")
    List<Meal> favorites(@SessionAttribute long owner) {
        return db.sql("""
                SELECT id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                    saturated_fat, barcode, category, eaten_at
                FROM favorites WHERE owner = ? ORDER BY day, id
                """)
                .param(owner).query(Meal.class).list();
    }

    @PostMapping("/favorites")
    Meal favorite(@SessionAttribute long owner, @Valid @RequestBody Meal meal) {
        return db.sql("""
                INSERT INTO favorites(owner, day, name, grams, calories, source, unit, protein, carbs, fat,
                    sugars, fiber, saturated_fat, barcode, category, eaten_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                    saturated_fat, barcode, category, eaten_at
                """).params(owner, meal.day(), meal.name(), meal.grams(), meal.calories(), meal.source(),
                        meal.unit(), meal.protein(), meal.carbs(), meal.fat(), meal.sugars(), meal.fiber(),
                        meal.saturatedFat(), meal.barcode(), meal.category(), meal.eatenAt())
                .query(Meal.class).single();
    }

    @DeleteMapping("/favorites/{id}")
    void removeFavorite(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM favorites WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    record Copy(@NotNull LocalDate day) {
    }

    @PostMapping("/copy")
    @Transactional
    List<Meal> copy(@SessionAttribute long owner, @Valid @RequestBody Copy input) {
        db.sql("SELECT id FROM accounts WHERE id = ? FOR UPDATE").param(owner).query(Long.class).single();
        long count = db.sql("SELECT count(*) FROM meals WHERE owner = ? AND day BETWEEN ? AND ?")
                .params(owner, input.day().minusDays(1), input.day()).query(Long.class).single();
        if (count > 100) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        return db.sql("""
                INSERT INTO meals(owner, day, name, grams, calories, source, unit, protein, carbs, fat,
                    sugars, fiber, saturated_fat, barcode, category, eaten_at)
                SELECT owner, ?, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                    saturated_fat, barcode, category, eaten_at FROM meals WHERE owner = ? AND day = ? ORDER BY id
                RETURNING id, day, name, grams, calories, source, unit, protein, carbs, fat, sugars, fiber,
                    saturated_fat, barcode, category, eaten_at
                """).params(input.day(), owner, input.day().minusDays(1)).query(Meal.class).list();
    }

    @DeleteMapping("/{id}")
    void delete(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM meals WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
