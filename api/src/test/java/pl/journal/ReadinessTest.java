package pl.journal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

import io.micrometer.core.instrument.MeterRegistry;

@SpringBootTest(properties = "PRIVATE_SIGNUP=true")
@AutoConfigureMockMvc
class ReadinessTest {
    @Autowired
    JdbcClient db;

    @Autowired
    MockMvc http;

    @Autowired
    ObjectMapper json;

    @Autowired
    MeterRegistry metrics;

    @MockitoBean
    CaptchaService captcha;

    @MockitoBean
    RegistrationMail mail;

    private long account(String email) {
        return db.sql("INSERT INTO accounts(email, password_hash) VALUES (?, 'fixture') RETURNING id")
                .param(email).query(Long.class).single();
    }

    private String submit(String path, String input) throws Exception {
        return http.perform(post("/api/auth/" + path).contentType("application/json")
                .header("X-Journal", "1").content(input)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    @Test
    void countsOnlyPublicPageNamesWithoutStartingSessions() throws Exception {
        String path = "/api/privacy/visit";
        String metric = "journal.public.views";
        var counter = metrics.counter(metric, "page", "home");
        double initial = counter.count();
        var result = http.perform(post(path).header("X-Journal", "1").contentType("text/plain").content("home"))
                .andExpect(status().isOk()).andReturn();
        assertNull(result.getRequest().getSession(false));
        assertEquals(initial + 1, counter.count());
        int before = metrics.find(metric).counters().size();
        for (String page : List.of("account", "thanks", "login?contact=private", "home/other")) {
            http.perform(post(path).header("X-Journal", "1").contentType("text/plain").content(page))
                    .andExpect(status().isBadRequest());
        }
        http.perform(post(path).contentType("text/plain").content("home")).andExpect(status().isForbidden());
        http.perform(post(path).header("X-Journal", "1").header("Sec-Fetch-Site", "cross-site")
                .contentType("text/plain").content("home")).andExpect(status().isForbidden());
        assertEquals(initial + 1, counter.count());
        assertEquals(before, metrics.find(metric).counters().size());
    }

    @Test
    @Transactional
    void revealsAnExistingAccountOnlyAfterEmailVerification() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        String lookup = "{\"email\":\"" + email + "\"}";
        String unused = submit("availability", lookup);
        account(email);
        assertEquals(unused, submit("availability", lookup));
        String input = """
                {"email":"%s","nickname":"Tester%s","password":"Secure-Test-2026","termsVersion":"2026-12-19"}
                """.formatted(email, email.substring(0, 7));
        String id = json.readTree(submit("register", input)).get("challenge").asText();
        var code = ArgumentCaptor.forClass(String.class);
        verify(mail).send(eq(email), code.capture());
        http.perform(post("/api/auth/verify").header("X-Journal", "1").contentType("application/json")
                .content("{\"challenge\":\"" + id + "\",\"code\":\"" + code.getValue() + "\"}"))
                .andExpect(status().isConflict());
        assertEquals("fixture", db.sql("SELECT password_hash FROM accounts WHERE email = ?")
                .param(email).query(String.class).single());
    }

    @Test
    @ExtendWith(OutputCaptureExtension.class)
    void omitsRejectedValuesFromLogsAndResponses(CapturedOutput output) throws Exception {
        String marker = "Private-" + UUID.randomUUID();
        var response = http.perform(post("/api/auth/google/link").header("X-Journal", "1")
                .contentType("application/json").content("{\"password\":\"" + marker.repeat(3) + "\"}"))
                .andExpect(status().isBadRequest()).andReturn().getResponse();
        assertFalse(response.getContentAsString().contains(marker));
        assertFalse(output.getAll().contains(marker));
    }

    @Test
    void readsLargeHistoryConcurrently() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        long owner = account(email);
        try (var pool = Executors.newFixedThreadPool(4)) {
            db.sql("INSERT INTO journal_access(owner, version, accepted_at) VALUES (?, ?, now())")
                    .params(owner, PrivacyController.VERSION).update();
            db.sql("""
                    INSERT INTO training_sets(owner, day, exercise, kg, reps)
                    SELECT ?, date '2026-03-16' - n / 20, 'Exercise ' || (n % 15), 50, 8
                    FROM generate_series(0, 29999) n
                    """).param(owner).update();
            var requests = new ArrayList<Future<Long>>();
            for (int i = 0; i < 40; i++) {
                requests.add(pool.submit(() -> {
                    var session = new MockHttpSession();
                    session.setAttribute("owner", owner);
                    session.setAttribute("version", 0L);
                    long start = System.nanoTime();
                    var response = http.perform(get("/api/overview?day=2026-03-16").session(session))
                            .andExpect(status().isOk()).andReturn().getResponse();
                    long duration = System.nanoTime() - start;
                    var result = json.readTree(response.getContentAsByteArray());
                    assertEquals(20, result.get("week").get(0).get("sets").asInt());
                    assertEquals(50, result.get("best").get("kg").asInt());
                    return duration;
                }));
            }
            var durations = new ArrayList<Long>();
            for (var request : requests) {
                durations.add(request.get());
            }
            Collections.sort(durations);
            System.out.printf("Overview MockMvc n=40 workers=4 p50=%.2f ms p95=%.2f ms%n",
                    durations.get(19) / 1e6, durations.get(37) / 1e6);
        } finally {
            db.sql("DELETE FROM accounts WHERE id = ? AND email = ?").params(owner, email).update();
        }
    }
}
