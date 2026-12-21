package pl.journal;

import java.util.HashMap;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.core.JsonProcessingException;

import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import pl.journal.MealController.Meal;
import pl.journal.PlanController.Plan;
import pl.journal.RecipeController.Recipe;
import pl.journal.TimelineController.Booking;
import pl.journal.TimelineController.Measurement;
import pl.journal.TimelineController.Weight;
import pl.journal.TrainingController.Entry;
import pl.journal.WaterController.Water;

@Service
class GuestTransfer {
    private final JdbcClient db;
    private final UsageLimits limits;
    private final GoalsController goals;
    private final PlanController plans;
    private final TimelineController timeline;
    private final TrainingController training;
    private final MealController meals;
    private final RecipeController recipes;
    private final WaterController water;

    GuestTransfer(JdbcClient db, UsageLimits limits, GoalsController goals, PlanController plans,
            TimelineController timeline, TrainingController training, MealController meals,
            RecipeController recipes, WaterController water) {
        this.db = db;
        this.limits = limits;
        this.goals = goals;
        this.plans = plans;
        this.timeline = timeline;
        this.training = training;
        this.meals = meals;
        this.recipes = recipes;
        this.water = water;
    }

    record Batch(@NotNull UUID batchId, @NotNull @Size(max = 64) String workoutKey,
            @Valid @NotNull GoalsController.Goals goals,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Plan> plans,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Booking> schedule,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Entry> sets,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Meal> meals,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Meal> favorites,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Recipe> recipes,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Water> water,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Weight> weights,
            @NotNull @Size(max = 1500) List<@NotNull @Valid Measurement> measurements) {
    }

    void save(long owner, HttpSession session, Batch batch) throws JsonProcessingException {
        if (!Boolean.TRUE.equals(session.getAttribute("registration"))
                || !batch.workoutKey().equals(session.getAttribute("workoutKey"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        int changed = db.sql("""
                UPDATE journal_access SET guest_transfer = ?
                WHERE owner = ? AND guest_transfer IS NULL
                """).params(batch.batchId(), owner).update();
        if (changed == 0) {
            if (db.sql("SELECT EXISTS(SELECT 1 FROM journal_access WHERE owner = ? AND guest_transfer = ?)")
                    .params(owner, batch.batchId()).query(Boolean.class).single()) {
                return;
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }

        int count = 1 + batch.plans().size() + batch.schedule().size() + batch.sets().size()
                + batch.meals().size() + batch.favorites().size() + batch.recipes().size()
                + batch.water().size() + batch.weights().size() + batch.measurements().size();
        limits.writes(owner, count);
        goals.save(owner, batch.goals());
        var ids = new HashMap<Long, Long>();
        for (var plan : batch.plans().reversed()) {
            if (plan.id() <= 0 || ids.containsKey(plan.id())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            ids.put(plan.id(), plans.create(owner, plan).id());
        }
        for (var booking : batch.schedule()) {
            Long plan = ids.get(booking.planId());
            if (plan == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            timeline.saveBooking(owner, new TimelineController.Booking(0, booking.day(), plan));
        }
        for (var entry : batch.sets()) {
            if (entry.durationSeconds() != null && (entry.durationSeconds() < 0 || entry.workoutId() == null)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            training.insert(owner, entry, entry.durationSeconds());
        }
        for (var meal : batch.meals()) {
            meals.create(owner, meal);
        }
        for (var favorite : batch.favorites()) {
            meals.favorite(owner, favorite);
        }
        for (var recipe : batch.recipes()) {
            recipes.create(owner, recipe);
        }
        for (var drink : batch.water()) {
            water.add(owner, drink);
        }
        for (var weight : batch.weights()) {
            timeline.weigh(owner, weight);
        }
        for (var measurement : batch.measurements()) {
            timeline.measure(owner, measurement);
        }
    }
}
