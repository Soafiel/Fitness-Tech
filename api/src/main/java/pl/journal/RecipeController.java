package pl.journal;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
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

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/recipes")
class RecipeController {
    private final JdbcClient db;
    private final ObjectMapper json;

    RecipeController(JdbcClient db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record Ingredient(@NotBlank @Size(max = 200) String name, @NotNull @Pattern(regexp = "g|ml") String unit,
            @DecimalMin("0.01") @Max(10000) double amount, @NotNull @Min(0) @Max(10000) Double calories,
            @Min(0) @Max(1000) Double protein, @Min(0) @Max(1000) Double carbs, @Min(0) @Max(1000) Double fat,
            @Min(0) @Max(1000) Double sugars, @Min(0) @Max(1000) Double saturatedFat, @Min(0) @Max(1000) Double fiber) {
    }

    record Recipe(long id, @NotBlank @Size(max = 100) String name, @Min(1) @Max(100) int portions,
            @Min(1) @Digits(integer = 6, fraction = 2) double yieldGrams,
            @NotNull @Size(min = 1, max = 50) List<@NotNull @Valid Ingredient> ingredients) {
    }

    private String ingredients(Recipe recipe) throws JsonProcessingException {
        if (recipe.yieldGrams() < recipe.portions() || recipe.yieldGrams() > 10000 * recipe.portions()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return json.writeValueAsString(recipe.ingredients());
    }

    @GetMapping
    List<Recipe> list(@SessionAttribute long owner) {
        return db.sql("SELECT * FROM recipes WHERE owner = ? ORDER BY id DESC").param(owner).query((row, i) -> {
            try {
                return new Recipe(row.getLong("id"), row.getString("name"), row.getInt("portions"),
                        row.getDouble("yield_grams"), List.of(json.readValue(row.getString("ingredients"), Ingredient[].class)));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
            }
        }).list();
    }

    @PostMapping
    Recipe create(@SessionAttribute long owner, @RequestBody @Valid Recipe recipe) throws JsonProcessingException {
        long id = db.sql("""
                INSERT INTO recipes(owner, name, portions, yield_grams, ingredients)
                VALUES (?, ?, ?, ?, CAST(? AS jsonb)) RETURNING id
                """).params(owner, recipe.name(), recipe.portions(), recipe.yieldGrams(), ingredients(recipe))
                .query(Long.class).single();
        return new Recipe(id, recipe.name(), recipe.portions(), recipe.yieldGrams(), recipe.ingredients());
    }

    @PutMapping("/{id}")
    Recipe update(@SessionAttribute long owner, @PathVariable long id, @RequestBody @Valid Recipe recipe)
            throws JsonProcessingException {
        int count = db.sql("""
                UPDATE recipes SET name = ?, portions = ?, yield_grams = ?, ingredients = CAST(? AS jsonb)
                WHERE owner = ? AND id = ?
                """).params(recipe.name(), recipe.portions(), recipe.yieldGrams(), ingredients(recipe), owner, id).update();
        if (count != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return new Recipe(id, recipe.name(), recipe.portions(), recipe.yieldGrams(), recipe.ingredients());
    }

    @DeleteMapping("/{id}")
    void delete(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM recipes WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
