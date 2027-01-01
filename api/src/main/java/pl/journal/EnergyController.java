package pl.journal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
class EnergyController {
    private final JdbcClient db;
    private final ObjectMapper json;
    private final URI endpoint;
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();

    EnergyController(JdbcClient db, ObjectMapper json,
            @Value("${ENERGY_URL:http://localhost:8000/internal/energy}") URI endpoint) {
        this.db = db;
        this.json = json;
        this.endpoint = endpoint;
    }

    record Logged(long id, LocalDate day, String exercise, double kg, int reps, Integer rir, String workoutId, Double recentMax) {
    }

    @GetMapping("/api/energy")
    JsonNode energy(@SessionAttribute long owner, @RequestParam List<LocalDate> days) {
        if (days.isEmpty() || days.size() > 8) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        var sets = db.sql("""
                SELECT s.id, s.day, s.exercise, s.kg, s.reps, s.rir, s.workout_id::text AS workout_id,
                    (SELECT t.kg FROM training_sets t
                     WHERE t.owner = s.owner AND t.tested_max
                       AND lower(trim(t.exercise)) = lower(trim(s.exercise))
                       AND t.day BETWEEN s.day - 90 AND s.day
                       AND (t.day < s.day OR t.workout_id IS NOT DISTINCT FROM s.workout_id)
                     ORDER BY t.day DESC, t.kg DESC LIMIT 1) AS recent_max
                FROM training_sets s WHERE s.owner = :owner AND s.day IN (:days)
                LIMIT 5001
                """).param("owner", owner).param("days", days).query(Logged.class).list();
        if (sets.isEmpty()) return json.createObjectNode();
        if (sets.size() > 5000) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        var profiles = db.sql("SELECT profile::text FROM exercise_energy ORDER BY code")
                .query((row, i) -> json.readTree(row.getString(1))).list();
        var body = json.writeValueAsBytes(Map.of("sets", sets, "profiles", profiles));
        var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(4))
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        try {
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() == 200) return json.readTree(response.body());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        } catch (IOException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Analytics unavailable", error);
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
    }
}
