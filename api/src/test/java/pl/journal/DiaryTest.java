package pl.journal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(properties = "SIGNUP_DAILY_LIMIT=2000")
@AutoConfigureMockMvc
class DiaryTest {
    private final String testPassword = "Aa1!" + UUID.randomUUID();

    @Autowired
    MockMvc http;

    @Autowired
    ObjectMapper json;

    @Autowired
    JdbcClient db;

    @MockitoBean
    CaptchaService captcha;

    @MockitoBean
    RegistrationMail mail;

    private String credentials() {
        return credentials("User" + UUID.randomUUID().toString().substring(0, 8));
    }

    private String credentials(String nickname) {
        return """
                {"email":"%s@example.org","password":"%s","nickname":"%s","termsVersion":"2026-12-19"}
                """.formatted(UUID.randomUUID(), testPassword, nickname);
    }

    private ResultActions send(String path, String input) throws Exception {
        return http.perform(post("/api/auth/" + path).header("X-Journal", "1")
                .contentType("application/json").content(input));
    }

    private String sentCode(String input) throws Exception {
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).send(eq(json.readTree(input).get("email").asString()), code.capture());
        return code.getValue();
    }

    private String register(String input) throws Exception {
        var result = send("register", input).andExpect(status().isOk()).andExpect(jsonPath("$.code").doesNotExist())
                .andReturn();
        assertNull(result.getRequest().getSession(false));
        return json.readTree(result.getResponse().getContentAsString()).get("challenge").asString();
    }

    private String confirmation(String challenge, String code) {
        return """
                {"challenge":"%s","code":"%s"}
                """.formatted(challenge, code);
    }

    private MockHttpSession auth(String action, String input) throws Exception {
        if (action.equals("register")) {
            var session = auth("verify", confirmation(register(input), sentCode(input)));
            write(session, "/api/privacy/accept", """
                    {"health":true,"version":"2026-12-19"}
                    """).andExpect(status().isOk());
            return session;
        }
        return (MockHttpSession) http.perform(post("/api/auth/" + action).header("X-Journal", "1")
                .contentType("application/json").content(input)).andExpect(status().isOk())
                .andReturn().getRequest().getSession(false);
    }

    @Test
    @Transactional
    void energyOnlyReadsRequestedDaysForTheSignedInAccount() throws Exception {
        var user = auth("register", credentials());
        String path = "/api/energy?days=2026-03-16,2026-03-17";
        http.perform(get(path)).andExpect(status().isUnauthorized());
        http.perform(get(path).session(user)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        assertEquals(16, db.sql("SELECT count(*) FROM exercise_energy").query(Integer.class).single());
        http.perform(get("/api/energy?days=" + "2026-03-16,".repeat(8) + "2026-03-17").session(user))
                .andExpect(status().isBadRequest());
    }

    @Test
    @Transactional
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "RUN_ENERGY_TEST", matches = "true")
    void energyUsesPriorPersonalMaximumViaFastApi() throws Exception {
        var user = auth("register", credentials());
        var other = auth("register", credentials());
        Object id = user.getAttribute("owner");
        db.sql("""
                INSERT INTO training_sets(owner,day,exercise,kg,reps,tested_max) VALUES
                (?, '2026-03-15','Bench press',100,1,true),
                (?, '2026-03-18','Bench press',200,1,true),
                (?, '2026-03-16','Bench press',180,1,true)
                """).params(id, id, other.getAttribute("owner")).update();
        var row = db.sql("""
                INSERT INTO training_sets(owner,day,exercise,kg,reps)
                VALUES (?, '2026-03-16','Bench press',80,8) RETURNING id
                """).param(id).query(Long.class).single();
        var result = http.perform(get("/api/energy?days=2026-03-16,2026-03-17").session(user))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1)).andReturn();
        var energy = json.readTree(result.getResponse().getContentAsString()).get(row.toString());
        db.sql("""
                INSERT INTO training_sets(owner,day,exercise,kg,reps,tested_max,workout_id)
                VALUES (?, '2026-03-16','Bench press',160,1,true,?)
                """).params(id, UUID.randomUUID()).update();
        var later = http.perform(get("/api/energy?days=2026-03-16").session(user)).andExpect(status().isOk()).andReturn();
        assertEquals(energy, json.readTree(later.getResponse().getContentAsString()).get(row.toString()));
        assertEquals("profile", energy.get("method").asString());
        assertEquals(80, energy.get("relative").asDouble(), 1e-8);
        assertEquals(8 * 60 * 0.44 / 8.64, energy.get("seconds").asDouble(), 1e-8);
        assertEquals((11.41 / 78.67 - 1.0 / 60) * 8 * 0.44 / 8.64, energy.get("perKg").asDouble(), 1e-8);
    }

    @Test
    void transfersGuestEntriesOnceToTheVerifiedAccountOnly() throws Exception {
        var input = credentials();
        var owner = auth("verify", confirmation(register(input), sentCode(input)));
        var other = auth("register", credentials());
        String key = (String) owner.getAttribute("workoutKey");
        String batch = UUID.randomUUID().toString();
        String path = "/api/privacy/accept";
        String payload = """
                {"version":"2026-12-19","health":true,"guest":{
                    "workoutKey":"%s","batchId":"%s","goals":{"waterMl":2300,"body":null},
                    "plans":[{"id":999991,"name":"A","workoutType":"PUSH","vigorous":true,"exercises":[{"exercise":"Press","sets":3,"kg":62.5,"reps":8}]}],
                    "schedule":[{"day":"2026-12-21","planId":999991}],
                    "sets":[{"day":"2026-12-21","exercise":"Press","kg":62.5,"reps":8,
                        "workoutId":"%s","workoutType":"PUSH","vigorous":true,"durationSeconds":122}],
                    "meals":[{"day":"2026-12-21","name":"Rice","source":"manual","grams":150,"calories":220}],
                    "favorites":[{"day":"2026-12-21","name":"Milk","source":"manual","grams":100,"calories":55}],
                    "recipes":[{"name":"Rice","portions":1,"yieldGrams":150,
                        "ingredients":[{"name":"Rice","unit":"g","amount":150,"calories":220}]}],
                    "water":[{"day":"2026-12-21","ml":250},{"day":"2026-12-21","ml":500}],
                    "weights":[{"day":"2026-12-21","kg":76.5}],
                    "measurements":[{"day":"2026-12-21","kind":"arm","cm":37.5}]
                }}
                """.formatted(key, batch, UUID.randomUUID());
        write(other, path, payload).andExpect(status().isForbidden());
        write(owner, path, payload.replace("true", "false")).andExpect(status().isBadRequest());
        write(owner, path, payload.replace("62.5", "-1")).andExpect(status().isBadRequest());
        write(owner, path, payload.replace("999991}]", "999992}]")).andExpect(status().isBadRequest());
        write(owner, path, payload.replace("yieldGrams\":150", "yieldGrams\":20000")).andExpect(status().isBadRequest());
        var id = owner.getAttribute("owner");
        assertEquals(0, db.sql("SELECT count(*) FROM journal_access WHERE owner = ?").param(id).query(Integer.class).single());
        assertEquals(0, db.sql("SELECT count(*) FROM plans WHERE owner = ?").param(id).query(Integer.class).single());
        write(owner, path, payload).andExpect(status().isOk());
        write(owner, path, payload).andExpect(status().isOk());
        write(owner, path, payload.replace(batch, UUID.randomUUID().toString())).andExpect(status().isConflict());
        var login = auth("login", input);
        write(login, path, payload.replace(key, (String) login.getAttribute("workoutKey"))).andExpect(status().isForbidden());
        for (String endpoint : List.of("plans", "meals", "meals/favorites", "schedule", "sets", "recipes", "measurements", "weights")) {
            http.perform(get("/api/" + endpoint).session(login)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
            http.perform(get("/api/" + endpoint).session(other)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        }
        http.perform(get("/api/water").session(login)).andExpect(jsonPath("$.length()").value(2));
        http.perform(get("/api/sets").session(login)).andExpect(jsonPath("$[0].durationSeconds").value(122))
                .andExpect(jsonPath("$[0].workoutType").value("PUSH"))
                .andExpect(jsonPath("$[0].vigorous").value(true));
        http.perform(get("/api/plans").session(login)).andExpect(jsonPath("$[0].workoutType").value("PUSH"))
                .andExpect(jsonPath("$[0].vigorous").value(true));
        http.perform(get("/api/start").session(login)).andExpect(jsonPath("$.goals.waterMl").value(2300));
        assertEquals(1, db.sql("""
                SELECT count(*) FROM schedule s JOIN plans p ON p.id = s.plan_id
                WHERE p.owner = ? AND s.owner = ? AND p.name = 'A'
                """).params(id, id).query(Integer.class).single());
    }

    @Test
    void filtersSessionsBeforePaginationAndKeepsOldEntries() throws Exception {
        var user = auth("register", credentials());
        String entry = """
                {"day":"2026-03-01","exercise":"Press","kg":55,"reps":6,"workoutType":"PUSH","workoutId":"%s"}
                """.formatted(UUID.randomUUID());
        write(user, "/api/sets", entry).andExpect(jsonPath("$.workoutType").value("PUSH"));
        write(user, "/api/sets", entry.replace("PUSH", "PULL")).andExpect(status().isConflict());
        write(user, "/api/sets", entry.replace("PUSH", "invalid")).andExpect(status().isBadRequest());
        db.sql("""
                INSERT INTO training_sets(owner, day, exercise, kg, reps)
                SELECT ?, date '2026-03-01' + n, 'Row', 40, 8 FROM generate_series(1, 12) n
                """).param(user.getAttribute("owner")).update();
        http.perform(get("/api/workout-days?end=2026-03-15&workoutType=PUSH").session(user))
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0]").value("2026-03-01"));
        http.perform(get("/api/sets?workoutType=PUSH&limit=1").session(user)).andExpect(jsonPath("$[0].exercise").value("Press"));
        http.perform(get("/api/sets?workoutType=PULL").session(user)).andExpect(jsonPath("$").isEmpty());
        http.perform(get("/api/sets?limit=20").session(user)).andExpect(jsonPath("$.length()").value(13));
    }

    @Test
    void savesWorkoutMassAndSkipsBodyweightLoadRecords() throws Exception {
        var user = auth("register", credentials());
        var owner = user.getAttribute("owner");
        db.sql("INSERT INTO weights(owner,day,kg) VALUES (?, '2026-03-01',80), (?, '2026-03-04',85)")
                .params(owner, owner).update();
        for (int kg : new int[]{80, 81}) {
            UUID id = UUID.randomUUID();
            write(user, "/api/sets", """
                    {"day":"2026-03-02","exercise":"Podciąganie","kg":%d,"reps":8,"workoutId":"%s"}
                    """.formatted(kg, id)).andExpect(jsonPath("$.bodyKg").value(80));
            write(user, "/api/sets/finish", """
                    {"day":"2026-03-02","workoutId":"%s","seconds":600,"bodyKg":%d}
                    """.formatted(id, kg)).andExpect(jsonPath("$").isEmpty());
        }
        db.sql("UPDATE weights SET kg = 95 WHERE owner = ?").param(owner).update();
        http.perform(get("/api/sets").session(user)).andExpect(jsonPath("$[0].bodyKg").value(81))
                .andExpect(jsonPath("$[1].bodyKg").value(80));
        http.perform(get("/api/sets/records").session(user)).andExpect(jsonPath("$").isEmpty());
        http.perform(get("/api/achievements").session(user)).andExpect(jsonPath("$.records").isEmpty());
        http.perform(get("/api/overview?day=2026-03-04").session(user)).andExpect(jsonPath("$.best").doesNotExist());
        for (String name : java.util.List.of("Pompki", "Podciąganie na drążku", "PUSH-UPS", "Przysiad bez obciążenia")) {
            assertEquals(true, db.sql("SELECT bodyweight_exercise(?)").param(name).query(Boolean.class).single());
        }
        assertEquals(false, db.sql("SELECT bodyweight_exercise('Wykroki z hantlami')").query(Boolean.class).single());
        write(user, "/api/sets", """
                {"day":"2026-03-02","exercise":"RDL","kg":80,"reps":6,"bodyKg":500}
                """).andExpect(status().isBadRequest());
    }

    @Test
    void dailyStepsAndIntensityArePrivateAndBounded() throws Exception {
        var user = auth("register", credentials());
        var other = auth("register", credentials());
        String path = "/api/movement?day=2026-03-04";
        String data = """
                {"day":"2026-03-03","steps":6000,"excluded":350,"kg":80.5,"intensity":"peak","minutes":45}
                """;
        for (String invalid : java.util.List.of(data.replace("350", "6001"), data.replace("peak", "fast"))) {
            http.perform(put("/api/movement").session(user).header("X-Journal","1")
                    .contentType("application/json").content(invalid)).andExpect(status().isBadRequest());
        }
        for (String body : java.util.List.of(data, data.replace("6000", "8000"))) {
            http.perform(put("/api/movement").session(user).header("X-Journal","1")
                    .contentType("application/json").content(body)).andExpect(status().isOk());
        }
        http.perform(get(path).session(other)).andExpect(jsonPath("$.days").isEmpty());
        http.perform(get(path).session(user)).andExpect(jsonPath("$.days.length()").value(1))
                .andExpect(jsonPath("$.days[0].steps").value(8000));
        http.perform(get("/api/movement?day=2026-03-09").session(user)).andExpect(jsonPath("$.days").isEmpty());
        http.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/movement?day=2026-03-03").session(user).header("X-Journal","1")).andExpect(status().isOk());
        http.perform(get(path).session(user)).andExpect(jsonPath("$.days").isEmpty());

        var id = UUID.randomUUID();
        String entry = """
                {"day":"2026-03-03","exercise":"RDL","kg":55,"reps":6,"intensity":"low","workoutId":"%s"}
                """.formatted(id);
        write(user, "/api/sets", entry.replace("low","unknown")).andExpect(status().isBadRequest());
        write(user, "/api/sets", entry).andExpect(jsonPath("$.intensity").value("low"));
        var next = UUID.randomUUID();
        write(user, "/api/sets", entry.replace("low","peak").replace("55,", "60,").replace(id.toString(), next.toString()))
                .andExpect(jsonPath("$.vigorous").value(true)).andExpect(jsonPath("$.intensity").value("peak"));
        write(user, "/api/sets/finish", """
                {"day":"2026-03-03","seconds":600,"workoutId":"%s"}
                """.formatted(next)).andExpect(jsonPath("$[0].kg").value(60)).andExpect(jsonPath("$[0].previous").value(55));
        http.perform(get(path).session(user)).andExpect(jsonPath("$.prior.length()").value(2));
        http.perform(get(path).session(other)).andExpect(jsonPath("$.prior").isEmpty());
    }

    @Test
    void changesIntensityOnlyForTheOwnersSelectedWorkout() throws Exception {
        var user = auth("register", credentials());
        var other = auth("register", credentials());
        var id = UUID.randomUUID();
        String entry = """
                {"day":"2026-03-01","exercise":"RDL","kg":55,"reps":6,"workoutType":"LEGS","workoutId":"%s"}
                """.formatted(id);
        write(user, "/api/sets", entry).andExpect(status().isOk());
        write(user, "/api/sets", entry.replace("RDL", "Siady")).andExpect(status().isOk());
        write(user, "/api/sets", entry.replace(id.toString(), UUID.randomUUID().toString())).andExpect(status().isOk());
        String settings = """
                {"day":"2026-03-01","workoutId":"%s","workoutType":"LOWER","vigorous":true,"restMode":"STILL","seconds":1800}
                """.formatted(id);
        http.perform(put("/api/sets/workout").session(user).header("X-Journal", "1")
                .contentType("application/json").content(settings.replace("STILL", "bogus"))).andExpect(status().isBadRequest());
        http.perform(put("/api/sets/workout").session(other).header("X-Journal", "1")
                .contentType("application/json").content(settings)).andExpect(status().isNotFound());
        http.perform(put("/api/sets/workout").session(user).header("X-Journal", "1")
                .contentType("application/json").content(settings)).andExpect(status().isOk());
        http.perform(get("/api/sets").session(user)).andExpect(jsonPath("$[0].vigorous").value(false))
                .andExpect(jsonPath("$[1].vigorous").value(true)).andExpect(jsonPath("$[2].vigorous").value(true))
                .andExpect(jsonPath("$[2].workoutType").value("LOWER"))
                .andExpect(jsonPath("$[0].restMode").value("LIGHT"))
                .andExpect(jsonPath("$[1].durationSeconds").value(1800))
                .andExpect(jsonPath("$[2].restMode").value("STILL"));
    }

    @Test
    void sharesTheLoginBudgetAcrossEmailAndNickname() throws Exception {
        String input = credentials();
        var user = auth("register", input);
        String nickname = json.readTree(input).get("nickname").asString();
        String wrong = input.replace(testPassword, "Wrong-Password-1");
        for (int attempt = 0; attempt < 6; attempt++) {
            send("login", attempt % 2 == 0 ? wrong :
                    "{\"login\":\"" + nickname + "\",\"password\":\"Wrong-Password-1\"}")
                    .andExpect(status().isUnauthorized());
        }
        send("login", input).andExpect(status().isUnauthorized());
        db.sql("UPDATE login_attempts SET started_at = now() - interval '11 minutes' WHERE owner = ?")
                .param(user.getAttribute("owner")).update();
        send("login", input).andExpect(status().isOk());
        assertEquals(0, db.sql("SELECT count(*) FROM login_attempts WHERE owner = ?")
                .param(user.getAttribute("owner")).query(Integer.class).single());
    }

    @Test
    @Transactional
    void loadsBoundedPagesAndAggregatesForLargeDiaries() throws Exception {
        var session = auth("register", credentials());
        var other = auth("register", credentials());
        Object owner = session.getAttribute("owner");
        db.sql("""
                INSERT INTO training_sets(owner, day, exercise, kg, reps)
                SELECT ?, date '2026-03-16' - (n - 1) / 300, 'Row', 20 + n % 50, 8
                FROM generate_series(1, 30000) n
                """).param(owner).update();
        db.sql("""
                INSERT INTO water(owner, day, ml)
                SELECT ?, date '2026-03-16' - (n - 1) / 10, 250 FROM generate_series(1, 10000) n
                """).param(owner).update();
        db.sql("""
                INSERT INTO meals(owner, day, name, grams, calories, source, barcode)
                SELECT ?, date '2026-03-16' - (n - 1) / 10, 'Test', 125, 150, 'catalog', '12345678'
                FROM generate_series(1, 10000) n
                """).param(owner).update();
        String first = "/api/sets?from=2026-03-16&to=2026-03-16&limit=250&exercise=row";
        var response = http.perform(get(first).session(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(250)).andReturn().getResponse();
        var cursor = json.readTree(response.getContentAsString()).get(249).get("id").asLong();
        http.perform(get(first + "&beforeDay=2026-03-16&beforeId=" + cursor).session(session))
                .andExpect(jsonPath("$.length()").value(50)).andExpect(jsonPath("$[0].id").value((int) cursor - 1));
        for (String endpoint : new String[] { "sets", "meals", "water", "weights", "measurements" }) {
            http.perform(get("/api/" + endpoint + "?limit=501").session(session)).andExpect(status().isBadRequest());
            http.perform(get("/api/" + endpoint + "?from=2026-03-17&to=2026-03-16").session(session))
                    .andExpect(status().isBadRequest());
            http.perform(get("/api/" + endpoint + "?beforeId=1").session(session)).andExpect(status().isBadRequest());
        }
        for (String endpoint : new String[] { "meals", "water" }) {
            http.perform(get("/api/" + endpoint + "?from=2026-03-16").session(session))
                    .andExpect(jsonPath("$.length()").value(10));
        }
        for (String path : new String[] { "sets", "sets/exercises", "meals/recent", "activity?end=2026-03-16",
                "workout-days?end=2026-03-16" }) {
            http.perform(get("/api/" + path).session(other)).andExpect(jsonPath("$").isEmpty());
        }
        http.perform(get("/api/start").session(session)).andExpect(jsonPath("$.goals.waterMl").value(2000))
                .andExpect(jsonPath("$.sets").doesNotExist());
        db.sql("SET LOCAL statement_timeout = '15s'").update();
        http.perform(get("/api/overview?day=2026-03-16").session(session))
                .andExpect(jsonPath("$.week[0].sets").value(300)).andExpect(jsonPath("$.best.kg").value(69));
        http.perform(get("/api/achievements").session(session)).andExpect(jsonPath("$.sets").value(30000))
                .andExpect(jsonPath("$.days").value(100)).andExpect(jsonPath("$.mealDays").value(1000));
        http.perform(get("/api/activity?end=2026-03-16").session(session)).andExpect(jsonPath("$.length()").value(91));
        http.perform(get("/api/workout-days?end=2026-03-16").session(session)).andExpect(jsonPath("$.length()").value(9));
        http.perform(get("/api/meals/recent").session(session)).andExpect(jsonPath("$.length()").value(1));
    }

    @Test
    void checksOneRegistrationFieldWithoutCreatingAnAccount() throws Exception {
        String nick = "Żuk_" + UUID.randomUUID().toString().substring(0, 7);
        String input = credentials(nick);
        String email = json.readTree(input).get("email").asString();
        String address = json.writeValueAsString(java.util.Map.of("email", email.toUpperCase(java.util.Locale.ROOT)));
        String name = json.writeValueAsString(java.util.Map.of("nickname", nick.toLowerCase(java.util.Locale.ROOT)));
        for (String field : new String[] { address, name }) {
            send("availability", field).andExpect(status().isOk()).andExpect(jsonPath("$.available").value(true));
        }
        send("availability", "{}").andExpect(status().isBadRequest());
        send("availability", input).andExpect(status().isBadRequest());
        send("availability", "{\"nickname\":\"ab\"}").andExpect(status().isBadRequest());
        send("availability", "{\"email\":\"a@b\"}").andExpect(status().isBadRequest());
        auth("register", input);
        for (String field : new String[] { address, name }) {
            send("availability", field).andExpect(status().isOk()).andExpect(jsonPath("$.available").value(false))
                    .andExpect(jsonPath("$.email").doesNotExist()).andExpect(jsonPath("$.nickname").doesNotExist());
        }
    }

    @Test
    void savesWeeklyPaceOnlyForValidGoals() throws Exception {
        var user = auth("register", credentials());
        String body = """
                {"waterMl":2000,"body":{"sex":"male","age":25,"heightCm":180,"weightKg":80,
                "targetKg":85,"activity":1.4,"weeklyGrams":250,"paceStart":"2026-03-01"}}
                """;
        write(user, "/api/goals", body).andExpect(status().isOk());
        http.perform(get("/api/goals").session(user)).andExpect(jsonPath("$.body.weeklyGrams").value(250))
                .andExpect(jsonPath("$.body.paceStart").value("2026-03-01"));
        for (String value : new String[] { "-50", "0", "125", "500", "null" }) {
            write(user, "/api/goals", body.replace("250", value)).andExpect(status().isBadRequest());
        }
        write(user, "/api/goals", body.replace("85", "80")).andExpect(status().isBadRequest());
        write(user, "/api/goals", body.replace("85", "75").replace("250", "500")).andExpect(status().isOk());
        write(user, "/api/goals", body.replace("250", "null").replace("\"2026-03-01\"", "null"))
                .andExpect(status().isOk());
        http.perform(get("/api/goals").session(user)).andExpect(jsonPath("$.body.weeklyGrams").doesNotExist());
    }

    @Test
    void checksNicknamesAndEmailBeforeCreatingAccount() throws Exception {
        for (String nickname : new String[] { "", "ab", "_abc", "ab.", "a..b", "abc d", "123", "a".repeat(21) }) {
            send("register", credentials(nickname)).andExpect(status().isBadRequest());
        }
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String input = credentials("Łukasz_" + suffix);
        String challenge = register(input);
        send("login", input).andExpect(status().isUnauthorized());
        send("resend", confirmation(challenge, "000000")).andExpect(status().isTooManyRequests());
        String confirmation = confirmation(challenge, sentCode(input));
        var session = auth("verify", confirmation);
        send("verify", confirmation).andExpect(status().isGone());
        send("register", credentials("łUKASZ_" + suffix)).andExpect(status().isUnprocessableEntity());
        send("register", input).andExpect(status().isConflict());
        String nickname = "Nowy." + suffix;
        var request = change(session, "nickname", credentials(nickname)).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").doesNotExist()).andReturn();
        String id = json.readTree(request.getResponse().getContentAsString()).get("challenge").asString();
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).sendNickname(eq(json.readTree(input).get("email").asString()), eq(nickname), code.capture());
        http.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.nickname").value("Łukasz_" + suffix));
        http.perform(get("/api/auth/nickname/pending").session(session)).andExpect(jsonPath("$.challenge").value(id))
                .andExpect(jsonPath("$.proposed").value(nickname)).andExpect(jsonPath("$.code").doesNotExist());
        String payload = confirmation(id, code.getValue());
        change(session, "nickname/confirm", payload).andExpect(status().isOk());
        change(session, "nickname/confirm", payload).andExpect(status().isGone());
        http.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.nickname").value(nickname));
        send("nickname", credentials("ABC")).andExpect(status().isUnauthorized());
    }

    private ResultActions change(MockHttpSession session, String path, String input) throws Exception {
        return http.perform(post("/api/auth/" + path).session(session).header("X-Journal", "1")
                .contentType("application/json").content(input));
    }

    @Test
    void limitsNicknameCodesAndBindsThemToTheOwner() throws Exception {
        String input = credentials();
        var session = auth("register", input);
        String other = credentials();
        var stranger = auth("register", other);
        change(session, "nickname", other).andExpect(status().isUnprocessableEntity());
        String target = credentials();
        var result = change(session, "nickname", target).andExpect(status().isOk()).andReturn();
        String id = json.readTree(result.getResponse().getContentAsString()).get("challenge").asString();
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).sendNickname(eq(json.readTree(input).get("email").asString()), anyString(), code.capture());
        change(session, "nickname", target).andExpect(status().isTooManyRequests());
        String correct = confirmation(id, code.getValue());
        change(stranger, "nickname/confirm", correct).andExpect(status().isGone());
        String wrong = confirmation(id, code.getValue().equals("000000") ? "111111" : "000000");
        for (int i = 0; i < 4; i++) {
            change(session, "nickname/confirm", wrong).andExpect(status().isBadRequest());
        }
        change(session, "nickname/confirm", wrong).andExpect(status().isGone());
        change(session, "nickname/confirm", correct).andExpect(status().isGone());
        db.sql("UPDATE nickname_changes SET sent_at = now() - interval '61 seconds' WHERE challenge = ?")
                .param(UUID.fromString(id)).update();
        var next = change(session, "nickname", target).andExpect(status().isOk()).andReturn();
        String second = json.readTree(next.getResponse().getContentAsString()).get("challenge").asString();
        verify(mail, times(2)).sendNickname(eq(json.readTree(input).get("email").asString()), anyString(), code.capture());
        change(session, "nickname/confirm", correct).andExpect(status().isGone());
        db.sql("UPDATE nickname_changes SET sent_at = now() - interval '16 minutes' WHERE challenge = ?")
                .param(UUID.fromString(second)).update();
        change(session, "nickname/confirm", confirmation(second, code.getValue())).andExpect(status().isGone());
    }

    @Test
    void passwordChangeRevokesOtherSessionsAndPendingCodes() throws Exception {
        String input = credentials();
        var session = auth("register", input);
        var other = auth("login", input);
        var result = change(session, "nickname", credentials()).andExpect(status().isOk()).andReturn();
        String id = json.readTree(result.getResponse().getContentAsString()).get("challenge").asString();
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).sendNickname(anyString(), anyString(), code.capture());
        String body = """
                {"currentPassword":"%s","newPassword":"Zmiana1!","confirmation":"Zmiana1!"}
                """.formatted(testPassword);
        send("password", body).andExpect(status().isUnauthorized());
        change(session, "password", body.replace(testPassword, testPassword + "x")).andExpect(status().isForbidden());
        change(session, "password", body.replaceFirst("Zmiana", "Rozne")).andExpect(status().isBadRequest());
        change(session, "password", body.replace("Zmiana1!", "Abc1!")).andExpect(status().isBadRequest());
        change(session, "password", body.replace("Zmiana1!", testPassword)).andExpect(status().isBadRequest());
        change(session, "password", body).andExpect(status().isOk());
        change(session, "nickname/confirm", confirmation(id, code.getValue())).andExpect(status().isGone());
        http.perform(get("/api/plans").session(session)).andExpect(status().isOk());
        http.perform(get("/api/plans").session(other)).andExpect(status().isUnauthorized());
        send("login", input).andExpect(status().isUnauthorized());
        auth("login", input.replace(testPassword, "Zmiana1!"));
    }

    @Test
    void rejectsExpiredCodesAndLimitsAttempts() throws Exception {
        String input = credentials();
        String challenge = register(input);
        String code = sentCode(input);
        String wrong = confirmation(challenge, code.equals("000000") ? "111111" : "000000");
        for (int i = 0; i < 4; i++) {
            send("verify", wrong).andExpect(status().isBadRequest());
        }
        send("verify", wrong).andExpect(status().isGone());
        send("verify", confirmation(challenge, code)).andExpect(status().isGone());
        String next = credentials();
        String id = register(next);
        db.sql("UPDATE registrations SET sent_at = now() - interval '16 minutes' WHERE challenge = ?")
                .param(UUID.fromString(id)).update();
        send("verify", confirmation(id, sentCode(next))).andExpect(status().isGone());
    }

    @Test
    void resendsAfterCooldownAndAcceptsTheLatestCode() throws Exception {
        String input = credentials();
        String id = register(input);
        db.sql("UPDATE registrations SET sent_at = now() - interval '61 seconds' WHERE challenge = ?")
                .param(UUID.fromString(id)).update();
        send("resend", confirmation(id, "000000")).andExpect(status().isOk());
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail, times(2)).send(eq(json.readTree(input).get("email").asString()), code.capture());
        auth("verify", confirmation(id, code.getValue()));
    }

    @Test
    void rollsBackWhenMailFails() throws Exception {
        String input = credentials();
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE)).doNothing()
                .when(mail).send(anyString(), anyString());
        send("register", input).andExpect(status().isServiceUnavailable());
        register(input);
    }

    @Test
    void enforcesSessionAndHeader() throws Exception {
        http.perform(get("/api/plans")).andExpect(status().isUnauthorized());
        http.perform(post("/api/auth/register")).andExpect(status().isForbidden());
        String input = credentials();
        MockHttpSession session = auth("register", input);
        http.perform(post("/api/auth/logout").header("X-Journal", "1").session(session)).andExpect(status().isOk());
        http.perform(post("/api/auth/login").header("X-Journal", "1").contentType("application/json")
                .content(input.replace(testPassword, "invalid-pass"))).andExpect(status().isUnauthorized());
        http.perform(get("/api/auth/me").session(auth("login", input))).andExpect(jsonPath("$.email").exists());
    }

    @Test
    void rejectsWeakPasswordsOnlyForNewAccounts() throws Exception {
        String input = credentials();
        for (String password : new String[] { "Small1!", "Aa1😀abc", "only-small-letters-1", "ONLY-UPPERCASE-1",
                "No-Digits-In-This", "WithoutSymbols123", "Aa1!" + "ż".repeat(35) }) {
            http.perform(post("/api/auth/register").header("X-Journal", "1").contentType("application/json")
                    .content(input.replace(testPassword, password))).andExpect(status().isBadRequest());
        }
        String email = json.readTree(input).get("email").asString();
        db.sql("INSERT INTO accounts(email, password_hash) VALUES (?, ?)")
                .params(email, new BCryptPasswordEncoder().encode("legacy-pass")).update();
        MockHttpSession session = auth("login", input.replace(testPassword, "legacy-pass"));
        http.perform(get("/api/auth/me").session(session)).andExpect(jsonPath("$.email").value(email));
        auth("register", credentials().replace(testPassword, "Mały#123"));
    }

    @Test
    void separatesDiariesAndRecalculatesRecords() throws Exception {
        MockHttpSession owner = auth("register", credentials());
        MockHttpSession other = auth("register", credentials());
        verifyResource(owner, other, "plans", """
                {"name":"A","exercises":[{"exercise":"Martwy ciąg","sets":3,"kg":80,"reps":5}]}
                """);
        verifyResource(owner, other, "meals", """
                {"day":"2025-01-01","name":"Ryż","grams":100,"calories":120,"source":"manual"}
                """);
        verifyResource(owner, other, "sets", """
                {"day":"2025-01-01","exercise":"Martwy ciąg","kg":90,"reps":5}
                """);
        http.perform(get("/api/sets/records").session(owner)).andExpect(jsonPath("$").isEmpty());
        http.perform(post("/api/sets").session(owner).header("X-Journal", "1").contentType("application/json")
                .content("{\"kg\":-10}")).andExpect(status().isBadRequest());
    }

    @Test
    void keepsServingUnitsAndNutrients() throws Exception {
        MockHttpSession user = auth("register", credentials());
        String body = """
                {"day":"2025-01-01","name":"Test","grams":150,"unit":"ml","calories":87,
                "source":"catalog","protein":4.5,"carbs":6,"fat":5,"saturatedFat":2,"sugars":3,"barcode":"12345678"}
                """;
        http.perform(post("/api/meals").header("X-Journal", "1").session(user)
                .contentType("application/json").content(body)).andExpect(status().isOk())
                .andExpect(jsonPath("$.fat").value(5));
        http.perform(get("/api/meals").session(user)).andExpect(jsonPath("$[0].unit").value("ml"))
                .andExpect(jsonPath("$[0].protein").value(4.5)).andExpect(jsonPath("$[0].carbs").value(6))
                .andExpect(jsonPath("$[0].saturatedFat").value(2)).andExpect(jsonPath("$[0].sugars").value(3))
                .andExpect(jsonPath("$[0].fiber").doesNotExist()).andExpect(jsonPath("$[0].barcode").value("12345678"));
        http.perform(post("/api/meals").header("X-Journal", "1").session(user)
                .contentType("application/json").content(body.replace("4.5", "-1"))).andExpect(status().isBadRequest());
    }

    @Test
    void resetsPasswordsOnlyOnceAndRevokesSessions() throws Exception {
        String input = credentials();
        String email = json.readTree(input).get("email").asString();
        var session = auth("register", input);
        send("forgot", credentials()).andExpect(status().isOk());
        send("forgot", input).andExpect(status().isOk());
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail, timeout(5000)).sendRecovery(eq(email), code.capture());
        String reset = """
                {"email":"%s","password":"Changed1!","confirmation":"Changed1!","code":"%s"}
                """.formatted(email, code.getValue());
        send("reset", reset.replace(code.getValue(), "123")).andExpect(status().isBadRequest());
        send("reset", reset).andExpect(status().isOk());
        send("reset", reset).andExpect(status().isGone());
        http.perform(get("/api/sets").session(session)).andExpect(status().isUnauthorized());
        send("login", input).andExpect(status().isUnauthorized());
        auth("login", input.replace(testPassword, "Changed1!"));
    }

    @Test
    void guardsAdministrationAndInvalidatesBlockedSessions() throws Exception {
        var admin = auth("register", credentials());
        String input = credentials();
        var user = auth("register", input);
        String url = "/api/admin/users";
        http.perform(get(url).session(user)).andExpect(status().isForbidden());
        db.sql("UPDATE accounts SET admin = true WHERE id = ?").param(admin.getAttribute("owner")).update();
        http.perform(get(url).session(admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].email").doesNotExist()).andExpect(jsonPath("$[0].passwordHash").doesNotExist());
        String target = url + "/" + user.getAttribute("owner");
        String body = """
                {"blocked":true}
                """;
        write(user, target, body).andExpect(status().isForbidden());
        write(admin, url + "/" + admin.getAttribute("owner"), body).andExpect(status().isForbidden());
        write(admin, target, body).andExpect(status().isOk());
        http.perform(get("/api/sets").session(user)).andExpect(status().isUnauthorized());
        send("login", input).andExpect(status().isUnauthorized());
        write(admin, target, body.replace("true", "false")).andExpect(status().isOk());
        auth("login", input);
    }

    private ResultActions write(MockHttpSession session, String path, String input) throws Exception {
        return http.perform(post(path).session(session).header("X-Journal", "1")
                .contentType("application/json").content(input));
    }

    @Test
    void keepsCopiesPrivateAndDeletesAllAccountData() throws Exception {
        var input = credentials();
        var owner = auth("register", input);
        var other = auth("register", credentials());
        var id = owner.getAttribute("owner");
        String meal = """
                {"day":"2026-03-01","name":"Banan","grams":100,"calories":90,"source":"manual"}
                """;
        write(owner, "/api/meals", meal).andExpect(status().isOk());
        write(owner, "/api/meals/favorites", meal).andExpect(status().isOk());
        String copy = """
                {"day":"2026-03-02"}
                """;
        write(other, "/api/meals/copy", copy).andExpect(jsonPath("$").isEmpty());
        write(owner, "/api/meals/copy", copy).andExpect(jsonPath("$[0].day").value("2026-03-02"));
        String weight = """
                {"day":"2026-03-01","kg":85}
                """;
        write(owner, "/api/weights", weight).andExpect(status().isOk());
        write(owner, "/api/weights", weight.replace("85", "83")).andExpect(jsonPath("$.kg").value(83));
        http.perform(get("/api/weights").session(owner)).andExpect(jsonPath("$.length()").value(1));
        var plan = write(owner, "/api/plans", """
                {"name":"A","exercises":[{"exercise":"Press","sets":2,"kg":50,"reps":4}]}
                """).andReturn();
        String slot = """
                {"day":"2026-04-04","planId":%s}
                """.formatted(json.readTree(plan.getResponse().getContentAsString()).get("id"));
        write(other, "/api/schedule", slot).andExpect(status().isConflict());
        write(owner, "/api/schedule", slot).andExpect(status().isOk());
        write(owner, "/api/schedule", slot).andExpect(status().isConflict());
        String removal = """
                {"password":"%s","confirmation":"USUŃ"}
                """.formatted(testPassword);
        change(owner, "delete", removal.replace(testPassword, testPassword + "x")).andExpect(status().isForbidden());
        change(owner, "delete", removal).andExpect(status().isOk());
        send("login", input).andExpect(status().isUnauthorized());
        for (String table : new String[] { "plans", "meals", "favorites", "schedule", "weights" }) {
            assertEquals(0, db.sql("SELECT count(*) FROM " + table + " WHERE owner = ?")
                    .param(id).query(Integer.class).single());
        }
    }

    private void verifyResource(MockHttpSession owner, MockHttpSession other, String resource, String body)
            throws Exception {
        String path = "/api/" + resource;
        String response = http.perform(post(path).session(owner).header("X-Journal", "1")
                .contentType("application/json").content(body)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        long id = json.readTree(response).get("id").asLong();
        http.perform(get(path).session(other)).andExpect(jsonPath("$").isEmpty());
        http.perform(delete(path + "/" + id).session(other).header("X-Journal", "1")).andExpect(status().isNotFound());
        http.perform(get(path).session(owner)).andExpect(jsonPath("$[0].id").value(id));
        if (resource.equals("sets") || resource.equals("meals")) {
            http.perform(put(path + "/" + id).session(other).header("X-Journal", "1")
                    .contentType("application/json").content(body)).andExpect(status().isNotFound());
            http.perform(put(path + "/" + id).session(owner).header("X-Journal", "1")
                    .contentType("application/json").content(body.replace("2025-01-01", "2025-03-01")))
                    .andExpect(jsonPath("$.day").value("2025-03-01"));
        }
        if (resource.equals("sets")) {
            http.perform(get(path).session(owner)).andExpect(jsonPath("$[0].fatigue").doesNotExist());
            http.perform(get(path + "/records").session(owner)).andExpect(jsonPath("$[0].estimatedMax").value(105.0));
        }
        http.perform(delete(path + "/" + id).session(owner).header("X-Journal", "1")).andExpect(status().isOk());
        http.perform(get(path).session(owner)).andExpect(jsonPath("$").isEmpty());
    }

    @MockitoBean
    GoogleIdentity google;

    private ResultActions googlePost(MockHttpSession session, String path, String input) throws Exception {
        return http.perform(post("/api/auth/google/" + path).session(session).header("X-Journal", "1")
                .contentType("application/json").content(input));
    }

    @Test
    void googleRequiresStateAndPasswordBeforeLinkingAndUsesSubjectAfterwards() throws Exception {
        String input = credentials();
        auth("register", input);
        var flow = new GoogleIdentity.Flow("state", "verifier", "nonce", java.time.Instant.now().plusSeconds(60));
        var identity = new GoogleIdentity.Identity(UUID.randomUUID().toString(), json.readTree(input).get("email").asString(), false);
        org.mockito.Mockito.when(google.begin()).thenReturn(flow);
        org.mockito.Mockito.when(google.redirect(flow)).thenReturn("https://accounts.google.com/");
        org.mockito.Mockito.when(google.exchange(flow, "abc")).thenReturn(identity);
        var session = new MockHttpSession();
        String callback = "{\"state\":\"state\",\"code\":\"abc\"}";
        googlePost(session, "start", "{}").andExpect(status().isOk());
        googlePost(session, "finish", callback.replace(":\"state\"", ":\"wrong\""))
                .andExpect(status().isForbidden());
        googlePost(session, "finish", callback).andExpect(jsonPath("$.existing").value(true));
        googlePost(session, "finish", callback).andExpect(status().isForbidden());
        googlePost(session, "link", "{\"password\":\"wrong\"}").andExpect(status().isForbidden());
        googlePost(session, "link", input).andExpect(jsonPath("$.workoutKey").isString());
        var next = new MockHttpSession();
        googlePost(next, "start", "{}").andExpect(status().isOk());
        googlePost(next, "finish", callback).andExpect(jsonPath("$.email").value(identity.email()))
                .andExpect(jsonPath("$.pending").doesNotExist());
    }

    @Test
    void createsGoogleAccountForVerifiedGmailAndRequiresMailForOtherAddresses() throws Exception {
        var flow = new GoogleIdentity.Flow("state", "verifier", "nonce", java.time.Instant.now().plusSeconds(60));
        String subject = UUID.randomUUID().toString();
        String email = subject + "@gmail.com";
        org.mockito.Mockito.when(google.begin()).thenReturn(flow);
        org.mockito.Mockito.when(google.redirect(flow)).thenReturn("https://accounts.google.com/");
        org.mockito.Mockito.when(google.exchange(flow, "abc")).thenReturn(
                new GoogleIdentity.Identity(subject, subject + "@example.org", false),
                new GoogleIdentity.Identity(subject, email, true));
        var session = new MockHttpSession();
        String callback = """
                {"state":"state","code":"abc"}
                """;
        googlePost(session, "start", "{}").andExpect(status().isOk());
        googlePost(session, "finish", callback).andExpect(status().is(428));
        googlePost(session, "start", "{}").andExpect(status().isOk());
        googlePost(session, "finish", callback).andExpect(jsonPath("$.existing").value(false));
        String data = """
                {"nickname":"Test%s","password":"Secure-2026","confirmation":"Secure-2026","termsVersion":"2026-12-19"}
                """.formatted(subject.substring(0, 8));
        googlePost(session, "link", data.replace("Secure-2026", "a")).andExpect(status().isBadRequest());
        googlePost(session, "link", data).andExpect(status().isOk()).andExpect(jsonPath("$.email").value(email));
        send("login", json.writeValueAsString(java.util.Map.of("email", email, "password", "Secure-2026")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.email").value(email));
    }

    @Test
    void planEditsAndRecipeSnapshotsBelongToTheirOwners() throws Exception {
        var owner = auth("register", credentials());
        var other = auth("register", credentials());
        String plan = """
                {"name":"Routine","exercises":[{"exercise":"Row","sets":3,"kg":40,"reps":8}]}
                """;
        String recipe = """
                {"name":"Shake","portions":2,"yieldGrams":300,"ingredients":[
                {"name":"Milk","amount":200,"unit":"ml","calories":60,"protein":3},
                {"name":"Banana","amount":100,"unit":"g","calories":89}]}
                """;
        for (String endpoint : new String[] { "/api/plans", "/api/recipes" }) {
            String body = endpoint.endsWith("plans") ? plan : recipe;
            var result = http.perform(post(endpoint).session(owner).header("X-Journal", "1")
                    .contentType("application/json").content(body)).andExpect(status().isOk()).andReturn();
            String path = endpoint + "/" + json.readTree(result.getResponse().getContentAsString()).get("id");
            String updated = body.replace("Routine", "Changed").replace("Shake", "Changed");
            http.perform(put(path).session(other).header("X-Journal", "1")
                    .contentType("application/json").content(updated)).andExpect(status().isNotFound());
            http.perform(put(path).session(owner).header("X-Journal", "1")
                    .contentType("application/json").content(updated)).andExpect(status().isOk());
            http.perform(get(endpoint).session(other)).andExpect(jsonPath("$").isEmpty());
            http.perform(get(endpoint).session(owner)).andExpect(jsonPath("$[0].name").value("Changed"));
            http.perform(delete(path).session(owner).header("X-Journal", "1")).andExpect(status().isOk());
            http.perform(get(endpoint).session(owner)).andExpect(jsonPath("$").isEmpty());
        }
    }

    @Test
    void acceptsNicknameAndEmailWithoutChangingRegistrationRules() throws Exception {
        String nickname = "Żółw_" + UUID.randomUUID().toString().substring(0, 7);
        String input = credentials(nickname);
        auth("register", input);
        String login = json.writeValueAsString(java.util.Map.of("login", "  " + nickname.toUpperCase(java.util.Locale.ROOT)
                + " ", "password", testPassword));
        send("login", login).andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(json.readTree(input).get("email").asString()));
        send("login", login.replace(testPassword, testPassword + "x")).andExpect(status().isUnauthorized());
        send("login", input).andExpect(status().isOk());
        db.sql("UPDATE accounts SET blocked = TRUE WHERE nickname = ?").param(nickname).update();
        send("login", login).andExpect(status().isUnauthorized());
    }

    @Test
    void isolatesWorkoutTimesAndMeasurements() throws Exception {
        var owner = auth("register", credentials());
        var other = auth("register", credentials());
        String measure = """
                {"day":"2026-03-01","kind":"waist","cm":85.5}
                """;
        for (String value : new String[] { measure, measure.replace("85.5", "84.5") }) {
            http.perform(post("/api/measurements").session(owner).header("X-Journal", "1")
                    .contentType("application/json").content(value)).andExpect(status().isOk());
        }
        http.perform(post("/api/measurements").session(owner).header("X-Journal", "1")
                .contentType("application/json").content(measure.replace("waist", "other"))).andExpect(status().isBadRequest());
        http.perform(get("/api/measurements").session(other)).andExpect(jsonPath("$").isEmpty());
        http.perform(get("/api/measurements").session(owner)).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].cm").value(84.5));
        String id = UUID.randomUUID().toString();
        String set = """
                {"day":"2026-03-01","exercise":"Row","kg":55,"reps":6,"workoutId":"%s"}
                """.formatted(id);
        String finish = """
                {"day":"2026-03-01","workoutId":"%s","seconds":1875}
                """.formatted(id);
        http.perform(post("/api/sets").session(owner).header("X-Journal", "1")
                .contentType("application/json").content(set)).andExpect(status().isOk());
        http.perform(post("/api/sets/finish").session(other).header("X-Journal", "1")
                .contentType("application/json").content(finish)).andExpect(status().isNotFound());
        http.perform(post("/api/sets/finish").session(owner).header("X-Journal", "1")
                .contentType("application/json").content(finish)).andExpect(status().isOk());
        http.perform(get("/api/sets").session(owner)).andExpect(jsonPath("$[0].durationSeconds").value(1875))
                .andExpect(jsonPath("$[0].workoutId").value(id));
    }

    private record JournalData(MockHttpSession session, String marker, UUID workout, Map<String, Long> ids,
            Map<String, String> bodies) {
    }

    private JournalData createJournal(String marker, int value) throws Exception {
        var session = auth("register", credentials());
        var workout = UUID.randomUUID();
        var ids = new LinkedHashMap<String, Long>();
        var bodies = new LinkedHashMap<String, String>();
        String meal = """
                {"day":"2026-03-04","name":"%s","grams":100,"calories":120,"source":"manual"}
                """.formatted(marker);
        bodies.put("sets", """
                {"day":"2026-03-04","exercise":"%s","kg":%d,"reps":4,"workoutId":"%s"}
                """.formatted(marker, value, workout));
        bodies.put("meals", meal);
        bodies.put("meals/favorites", meal);
        bodies.put("recipes", """
                {"name":"%s","portions":1,"yieldGrams":100,"ingredients":[
                {"name":"%s","amount":100,"unit":"g","calories":120}]}
                """.formatted(marker, marker));
        bodies.put("weights", """
                {"day":"2026-03-04","kg":%d}
                """.formatted(value));
        bodies.put("measurements", """
                {"day":"2026-03-04","kind":"waist","cm":%d}
                """.formatted(value));
        bodies.put("water", """
                {"day":"2026-03-04","ml":%d}
                """.formatted(value));
        bodies.put("plans", """
                {"name":"%s","exercises":[{"exercise":"%s","sets":2,"kg":40,"reps":6}]}
                """.formatted(marker, marker));
        for (var entry : bodies.entrySet()) {
            var result = write(session, "/api/" + entry.getKey(), entry.getValue())
                    .andExpect(status().isOk()).andReturn();
            ids.put(entry.getKey(), json.readTree(result.getResponse().getContentAsByteArray()).get("id").asLong());
        }
        var scheduled = write(session, "/api/schedule", json.writeValueAsString(
                Map.of("day", "2026-03-04", "planId", ids.get("plans")))).andExpect(status().isOk()).andReturn();
        ids.put("schedule", json.readTree(scheduled.getResponse().getContentAsByteArray()).get("id").asLong());
        write(session, "/api/goals", json.writeValueAsString(Map.of("waterMl", value * 10))).andExpect(status().isOk());
        return new JournalData(session, marker, workout, ids, bodies);
    }

    private JsonNode snapshot(JournalData user) throws Exception {
        var result = http.perform(get("/api/privacy/export").session(user.session()))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertEquals("no-store", result.getHeader("Cache-Control"));
        var data = json.readTree(result.getContentAsByteArray());
        long owner = (long) user.session().getAttribute("owner");
        assertEquals(owner, data.at("/account/id").asLong());
        assertFalse(data.get("account").has("password_hash"));
        for (var table : List.of("training_sets", "meals", "plans", "weights", "measurements", "schedule", "water",
                "recipes", "favorites", "daily_goals", "journal_access")) {
            assertEquals(1, data.get(table).size(), table);
            assertEquals(owner, data.get(table).get(0).get("owner").asLong(), table);
        }
        assertEquals(1, data.get("exercises").size());
        assertEquals(user.ids().get("plans"), data.at("/exercises/0/plan_id").asLong());
        return data;
    }

    private void checkBoundaries(JournalData user, JournalData other) throws Exception {
        var mine = snapshot(user);
        var theirs = snapshot(other);
        assertFalse(mine.toString().contains(other.marker()));
        assertTrue(mine.toString().contains(user.marker()));
        for (var entry : other.ids().entrySet()) {
            String name = entry.getKey();
            String path = "/api/" + name;
            http.perform(get(path).session(user.session())).andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].id").value(user.ids().get(name).intValue()));
            String target = path + "/" + entry.getValue();
            if (List.of("sets", "meals", "plans", "recipes").contains(name)) {
                http.perform(put(target).session(user.session()).header("X-Journal", "1")
                        .contentType("application/json").content(user.bodies().get(name)))
                        .andExpect(status().isNotFound());
            }
            http.perform(delete(target).session(user.session()).header("X-Journal", "1"))
                    .andExpect(status().isNotFound());
        }
        write(user.session(), "/api/sets/finish", json.writeValueAsString(
                Map.of("day", "2026-03-04", "workoutId", other.workout(), "seconds", 190)))
                .andExpect(status().isNotFound());
        write(user.session(), "/api/schedule", json.writeValueAsString(
                Map.of("day", "2026-03-05", "planId", other.ids().get("plans")))).andExpect(status().isConflict());
        for (String endpoint : List.of("start", "sets/records", "sets/exercises", "overview?day=2026-03-04",
                "achievements")) {
            String body = http.perform(get("/api/" + endpoint).session(user.session()))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            assertTrue(body.contains(user.marker()), endpoint);
            assertFalse(body.contains(other.marker()), endpoint);
        }
        assertEquals(theirs, snapshot(other));
        assertEquals(mine, snapshot(user));
    }

    @Test
    void isolatesBothAccountsForReadsEditsDeletesAndExports() throws Exception {
        var a = createJournal("IrisOne", 61);
        var b = createJournal("MapleTwo", 84);
        checkBoundaries(a, b);
        checkBoundaries(b, a);
        var before = snapshot(b);
        editAndRemoveOwnEntries(a, 61);
        assertEquals(before, snapshot(b));
        editAndRemoveOwnEntries(b, 84);
        http.perform(get("/api/privacy/export")).andExpect(status().isUnauthorized());
    }

    private void editAndRemoveOwnEntries(JournalData user, int value) throws Exception {
        for (String name : List.of("weights", "measurements")) {
            write(user.session(), "/api/" + name, user.bodies().get(name).replace(Integer.toString(value), "67"))
                    .andExpect(jsonPath("$.id").value(user.ids().get(name).intValue()))
                    .andExpect(jsonPath(name.equals("weights") ? "$.kg" : "$.cm").value(67.0));
        }
        for (String name : List.of("plans", "meals", "sets", "recipes")) {
            http.perform(put("/api/" + name + "/" + user.ids().get(name)).session(user.session())
                    .header("X-Journal", "1").contentType("application/json")
                    .content(user.bodies().get(name).replace(user.marker(), "Edited")))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath(name.equals("sets") ? "$.exercise" : "$.name").value("Edited"));
        }
        for (var name : List.copyOf(user.ids().keySet()).reversed()) {
            String path = "/api/" + name;
            http.perform(delete(path + "/" + user.ids().get(name)).session(user.session()).header("X-Journal", "1"))
                    .andExpect(status().isOk());
            http.perform(get(path).session(user.session())).andExpect(jsonPath("$").isEmpty());
            http.perform(delete(path + "/" + user.ids().get(name)).session(user.session()).header("X-Journal", "1"))
                    .andExpect(status().isNotFound());
        }
    }
}
