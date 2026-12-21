package pl.journal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest(properties = { "AI_TOTAL_LIMIT=3", "AI_USER_DAILY_LIMIT=1", "AI_DAILY_LIMIT=3",
        "MAIL_DAILY_LIMIT=2", "MAIL_RECIPIENT_LIMIT=1", "SIGNUP_DAILY_LIMIT=1",
        "spring.flyway.schemas=guard_tests", "spring.datasource.hikari.schema=guard_tests" })
@AutoConfigureMockMvc
class ProtectionTest {
    @Autowired
    MockMvc http;

    @Autowired
    ObjectMapper json;

    @Autowired
    JdbcClient db;

    @Autowired
    UsageLimits limits;

    @MockitoBean
    PhotoService service;

    @MockitoBean
    RegistrationMail mail;

    record Challenge(String id, String answer) {
    }

    private Challenge challenge(MockHttpSession session, String action) throws Exception {
        var response = http.perform(post("/api/privacy/captcha").session(session).contentType("application/json")
                .header("X-Journal", "1").content(json.writeValueAsBytes(Map.of("action", action))))
                .andExpect(status().isOk()).andReturn().getResponse();
        var data = json.readTree(response.getContentAsByteArray());
        var values = data.get("question").asText().split(" [+] ");
        return new Challenge(data.get("id").asText(), Integer.toString(Integer.parseInt(values[0]) + Integer.parseInt(values[1])));
    }

    private ResultActions send(MockHttpSession session, String path, Object body, Challenge check) throws Exception {
        var request = post("/api/" + path).session(session).header("X-Journal", "1").contentType("application/json")
                .content(json.writeValueAsBytes(body));
        if (check != null) {
            request.header("X-Captcha-Id", check.id()).header("X-Captcha-Response", check.answer());
        }
        return http.perform(request);
    }

    private MockHttpSession user() {
        var session = new MockHttpSession();
        var id = db.sql("INSERT INTO accounts(email, password_hash) VALUES (?, ?) RETURNING id")
                .params(UUID.randomUUID() + "@example.invalid", new BCryptPasswordEncoder(4).encode("Testpass-1"))
                .query(Long.class).single();
        session.setAttribute("owner", id);
        session.setAttribute("version", 0L);
        session.setAttribute("workoutKey", UUID.randomUUID().toString());
        return session;
    }

    private void accept(MockHttpSession user) throws Exception {
        send(user, "privacy/accept", Map.of("health", true, "version", PrivacyController.VERSION), null)
                .andExpect(status().isOk());
    }

    private String image(int width) throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, 10, BufferedImage.TYPE_INT_RGB), "jpeg", bytes);
        return Base64.getEncoder().encodeToString(bytes.toByteArray());
    }

    @AfterEach
    void clean() {
        db.sql("DELETE FROM guard_tests.accounts").update();
        db.sql("DELETE FROM guard_tests.usage_limits").update();
    }

    @Test
    void requiresCaptchaAndConsumesItOnceForItsIntendedAction() throws Exception {
        var session = new MockHttpSession();
        for (String action : List.of("login", "register", "resend", "forgot", "google/start")) {
            send(session, "auth/" + action, Map.of(), null).andExpect(status().isPreconditionFailed());
        }
        var check = challenge(session, "login");
        send(session, "auth/forgot", Map.of(), check).andExpect(status().isPreconditionFailed());
        send(session, "auth/login", Map.of(), check).andExpect(status().isBadRequest());
        send(session, "auth/login", Map.of(), check).andExpect(status().isPreconditionFailed());
        var wrong = challenge(session, "register");
        send(session, "auth/register", Map.of(), new Challenge(wrong.id(), "0")).andExpect(status().isPreconditionFailed());
        send(session, "auth/register", Map.of(), wrong).andExpect(status().isPreconditionFailed());
        verify(mail, never()).send(anyString(), anyString());
    }

    @Test
    void requiresCurrentTermsAndDoesNotSendBeforeAcceptance() throws Exception {
        var session = new MockHttpSession();
        var body = Map.of("email", "tester@example.invalid", "password", "Testpass-1", "nickname", "Tester");
        send(session, "auth/register", body, challenge(session, "register")).andExpect(status().is(428));
        verify(mail, never()).send(anyString(), anyString());
    }

    @Test
    void verifiesProviderFieldsAndRejectsBadConfiguration() throws Exception {
        var validator = new Turnstile("site", "secret", "https://example.org", json);
        var ok = json.readTree("""
                {"success":true,"hostname":"example.org","action":"login","cdata":"once"}
                """);
        assertTrue(validator.valid(ok, "login", "once"));
        assertFalse(validator.valid(ok, "register", "once"));
        assertFalse(validator.valid(ok, "login", "twice"));
        assertFalse(validator.valid(json.readTree("{}"), "login", "once"));
        assertFalse(new Turnstile("site", "secret", "https://other.invalid", json).valid(ok, "login", "once"));
        assertThrows(IllegalStateException.class, () -> new CaptchaService(validator, "local", true));
        assertThrows(IllegalStateException.class, () -> new CaptchaService(
                new Turnstile("", "", "https://example.org", json), "turnstile", true));
    }

    @Test
    void reservesOnlyThreeSlotsUnderContention() throws Exception {
        var tasks = new ArrayList<Future<Boolean>>();
        try (var pool = Executors.newFixedThreadPool(6)) {
            for (long i = 1; i <= 16; i++) {
                long account = i;
                tasks.add(pool.submit(() -> {
                    try {
                        limits.photo(account);
                        return true;
                    } catch (ResponseStatusException error) {
                        assertEquals(429, error.getStatusCode().value());
                        return false;
                    }
                }));
            }
            int granted = 0;
            for (var task : tasks) {
                if (task.get()) granted++;
            }
            assertEquals(3, granted);
        }
        db.sql("UPDATE usage_limits SET period_start = now() - interval '3 days' WHERE scope <> 'ai_total'").update();
        limits.clean();
        assertThrows(ResponseStatusException.class, () -> limits.photo(100));
        assertEquals(3, db.sql("SELECT used FROM usage_limits WHERE scope = 'ai_total'").query(Integer.class).single());
    }

    @Test
    void capsMailByNormalizedRecipientAndAcrossTheService() {
        limits.email("Example.User+day@gmail.com");
        assertThrows(ResponseStatusException.class, () -> limits.email("exampleuser@googlemail.com"));
        limits.email("other@example.org");
        assertThrows(ResponseStatusException.class, () -> limits.email("third@example.org"));
        limits.signup();
        assertThrows(ResponseStatusException.class, limits::signup);
    }

    @Test
    void blocksPaidRequestsBeforeAuthenticationConsentAndImageValidation() throws Exception {
        var request = Map.of("image", image(10), "consent", true);
        send(new MockHttpSession(), "photo", request, null).andExpect(status().isUnauthorized());
        var user = user();
        send(user, "photo", request, challenge(user, "photo")).andExpect(status().isForbidden());
        accept(user);
        send(user, "photo", request, null).andExpect(status().isPreconditionFailed());
        send(user, "photo", request, challenge(user, "photo")).andExpect(status().isServiceUnavailable());
        when(service.enabled()).thenReturn(true);
        send(user, "photo", Map.of("image", image(10)), challenge(user, "photo")).andExpect(status().isBadRequest());
        for (String invalid : List.of("bad", image(1281))) {
            send(user, "photo", Map.of("image", invalid, "consent", true), challenge(user, "photo"))
                    .andExpect(status().isBadRequest());
        }
        verify(service, never()).analyze(anyString());
        when(service.analyze(anyString())).thenThrow(new ResponseStatusException(org.springframework.http.HttpStatus.BAD_GATEWAY));
        send(user, "photo", request, challenge(user, "photo")).andExpect(status().isBadGateway());
        send(user, "photo", request, challenge(user, "photo")).andExpect(status().isTooManyRequests());
        verify(service).analyze(anyString());
        assertEquals(1, db.sql("SELECT used FROM usage_limits WHERE scope = 'ai_total'").query(Integer.class).single());
    }

    @Test
    void isolatesTestCredentialsAndDestinations() {
        String local = "https://127.0.0.1:18443/v1/responses";
        assertThrows(IllegalStateException.class, () -> new PhotoService(json, "fixture", true, local, false));
        assertThrows(IllegalStateException.class, () -> new PhotoService(json, "test-only-a", true, "", false));
        assertThrows(IllegalStateException.class, () -> new PhotoService(json, "test-only-a", true, local, true));
        assertThrows(IllegalStateException.class,
                () -> new PhotoService(json, "test-only-a", true, "https://other.invalid", false));
        assertFalse(new PhotoService(json, "", true, "", false).enabled());
        assertFalse(new PhotoService(json, "test-only-a", false, local, false).enabled());
    }

    @Test
    void verifiesMealSchemaAndUsesBoundedPayload() throws Exception {
        var vision = new PhotoService(json, "fixture", true, "", false);
        var payload = json.valueToTree(vision.payload("jpeg"));
        assertEquals(384, payload.path("max_output_tokens").intValue());
        assertEquals("low", payload.at("/input/0/content/1/detail").asText());
        assertFalse(payload.path("store").booleanValue());
        assertFalse(payload.has("tools"));
        String meal = """
                {"food":true,"name":"Rice","grams":100,"calories":120,"protein":3,"carbs":27,
                 "fat":1,"sugars":0.1,"fiber":1,"saturatedFat":0.2}
                """;
        assertEquals("Rice", vision.parse(json.readTree(meal)).name());
        assertThrows(ResponseStatusException.class, () -> vision.parse(json.readTree(meal.replace("true", "false"))));
        assertThrows(ResponseStatusException.class, () -> vision.parse(json.readTree(meal.replace("0.1", "45"))));
        assertThrows(ResponseStatusException.class, () -> vision.parse(json.readTree("{}")));
    }

    @Test
    void exportIsPrivateAndWithdrawalWipesOnlyTheOwnerJournal() throws Exception {
        var first = user();
        var other = user();
        http.perform(get("/api/start").session(first)).andExpect(status().isForbidden());
        send(first, "privacy/accept", Map.of("health", false, "version", PrivacyController.VERSION), null)
                .andExpect(status().isBadRequest());
        accept(first);
        accept(other);
        for (var session : List.of(first, other)) {
            db.sql("INSERT INTO plans(owner, name) VALUES (?, ?)").params(session.getAttribute("owner"),
                    session == first ? "My plan" : "Other plan").update();
        }
        String data = http.perform(get("/api/privacy/export").session(first)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals("My plan", json.readTree(data).at("/plans/0/name").asText());
        assertFalse(data.contains("Other plan"));
        assertFalse(data.contains("password_hash"));
        assertFalse(data.contains("google_subject"));
        send(first, "privacy/withdraw", Map.of("password", "Testpass-1", "erase", true), null).andExpect(status().isOk());
        assertTrue(first.isInvalid());
        assertEquals("Other plan", db.sql("SELECT name FROM plans").query(String.class).single());
        assertEquals(2, db.sql("SELECT count(*) FROM accounts").query(Integer.class).single());
    }
}
