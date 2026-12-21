package pl.journal;

import java.time.LocalDate;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

@RestController
@RequestMapping("/api/water")
class WaterController {
    private final JdbcClient db;

    WaterController(JdbcClient db) {
        this.db = db;
    }

    record Water(long id, @NotNull LocalDate day, @Min(1) @Max(3000) int ml) {
    }

    @GetMapping
    List<Water> list(@SessionAttribute long owner, HistoryPage page) {
        return page.bind(db.sql("SELECT id, day, ml FROM water" + HistoryPage.RANGE + HistoryPage.ORDER), owner)
                .query(Water.class).list();
    }

    @PostMapping
    Water add(@SessionAttribute long owner, @Valid @RequestBody Water water) {
        return db.sql("INSERT INTO water (owner, day, ml) VALUES (?, ?, ?) RETURNING id, day, ml")
                .params(owner, water.day(), water.ml()).query(Water.class).single();
    }

    @DeleteMapping("/{id}")
    void delete(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM water WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
