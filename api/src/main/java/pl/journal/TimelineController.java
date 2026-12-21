package pl.journal;

import java.time.LocalDate;
import java.util.List;

import org.springframework.context.ApplicationEventPublisher;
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
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

@RestController
@RequestMapping("/api")
class TimelineController {
    private final JdbcClient db;
    private final ApplicationEventPublisher events;

    TimelineController(JdbcClient db, ApplicationEventPublisher events) {
        this.events = events;
        this.db = db;
    }

    record Weight(long id, @NotNull LocalDate day, @Min(30) @Max(400) @Digits(integer = 3, fraction = 1) double kg) {
    }

    record Booking(long id, @NotNull LocalDate day, @Min(1) long planId) {
    }

    record Measurement(long id, @NotNull LocalDate day,
            @NotNull @Pattern(regexp = "arm|waist|chest|hips|thigh|calf") String kind,
            @Min(1) @Max(400) @Digits(integer = 3, fraction = 1) double cm) {
    }

    @GetMapping("/measurements")
    List<Measurement> measurements(@SessionAttribute long owner, HistoryPage page) {
        return page.bind(db.sql("SELECT id, day, kind, cm FROM measurements" + HistoryPage.RANGE + HistoryPage.ORDER), owner)
                .query(Measurement.class).list();
    }

    @PostMapping("/measurements")
    Measurement measure(@SessionAttribute long owner, @Valid @RequestBody Measurement input) {
        return db.sql("""
                INSERT INTO measurements(owner, day, kind, cm) VALUES (?, ?, ?, ?)
                ON CONFLICT (owner, day, kind) DO UPDATE SET cm = excluded.cm RETURNING id, day, kind, cm
                """).params(owner, input.day(), input.kind(), input.cm()).query(Measurement.class).single();
    }

    @DeleteMapping("/measurements/{id}")
    void deleteMeasurement(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM measurements WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @GetMapping("/weights")
    List<Weight> weights(@SessionAttribute long owner, HistoryPage page) {
        return page.bind(db.sql("SELECT id, day, kg FROM weights" + HistoryPage.RANGE + HistoryPage.ORDER), owner)
                .query(Weight.class).list();
    }

    @PostMapping("/weights")
    Weight weigh(@SessionAttribute long owner, @Valid @RequestBody Weight entry) {
        return db.sql("""
                INSERT INTO weights(owner, day, kg) VALUES (?, ?, ?)
                ON CONFLICT (owner, day) DO UPDATE SET kg = excluded.kg RETURNING id, day, kg
                """).params(owner, entry.day(), entry.kg()).query(Weight.class).single();
    }

    @DeleteMapping("/weights/{id}")
    void deleteWeight(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM weights WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @GetMapping("/schedule")
    List<Booking> calendar(@SessionAttribute long owner) {
        return db.sql("SELECT id, day, plan_id FROM schedule WHERE owner = ? ORDER BY day, id")
                .param(owner).query(Booking.class).list();
    }

    @PostMapping("/schedule")
    Booking plan(@SessionAttribute long owner, @Valid @RequestBody Booking input) {
        var saved = saveBooking(owner, input);
        events.publishEvent(new MobilePush.Scheduled(owner));
        return saved;
    }

    Booking saveBooking(long owner, Booking input) {
        return db.sql("""
                INSERT INTO schedule(owner, day, plan_id)
                SELECT owner, ?, id FROM plans WHERE owner = ? AND id = ?
                ON CONFLICT (owner, day, plan_id) DO NOTHING RETURNING id, day, plan_id
                """).params(input.day(), owner, input.planId()).query(Booking.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    @DeleteMapping("/schedule/{id}")
    void cancel(@SessionAttribute long owner, @PathVariable long id) {
        if (db.sql("DELETE FROM schedule WHERE owner = ? AND id = ?").params(owner, id).update() != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
