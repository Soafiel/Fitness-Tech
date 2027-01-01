package pl.journal;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.core.JsonGenerator;
import tools.jackson.databind.ObjectMapper;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/privacy")
class PrivacyController {
    static final String VERSION = "2026-12-19";
    private static final List<String> TABLES = List.of("daily_goals", "daily_movement", "plans", "schedule", "training_sets", "meals",
            "favorites", "recipes", "water", "weights", "measurements", "journal_access");
    private static final Set<String> PUBLIC_PAGES = Set.of("home", "privacy", "terms", "cookies", "contact");
    private final MeterRegistry metrics;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final CaptchaService captcha;
    private final Map<String, String> contact;
    private final LoginGuard guard;
    private final GuestTransfer transfer;

    PrivacyController(JdbcClient db, ObjectMapper json, CaptchaService captcha, LoginGuard guard,
            MeterRegistry metrics, GuestTransfer transfer,
            @Value("${OPERATOR_NAME:}") String name, @Value("${OPERATOR_ADDRESS:}") String address,
            @Value("${PRIVACY_EMAIL:}") String email, @Value("${COOKIE_SECURE:false}") boolean secure,
            @Value("${BACKUP_POLICY:}") String backups, @Value("${TRANSFER_POLICY:}") String transfers) {
        this.metrics = metrics;
        this.db = db;
        this.json = json;
        this.captcha = captcha;
        this.guard = guard;
        this.transfer = transfer;
        if (secure && (backups.isBlank() || transfers.isBlank() || name.isBlank() || address.isBlank() || !AccountController.validEmail(email))) {
            throw new IllegalStateException("Set OPERATOR_NAME, OPERATOR_ADDRESS and PRIVACY_EMAIL");
        }
        contact = Map.of("name", name.strip(), "address", address.strip(), "email", email.strip(), "version", VERSION,
                "backups", backups.strip(), "transfers", transfers.strip());
    }

    record Challenge(String action) {
    }

    record Consent(String version, boolean health, @Valid GuestTransfer.Batch guest) {
    }

    record Withdrawal(String password, boolean erase) {
    }

    @GetMapping("/info")
    Map<String, String> info() {
        return contact;
    }

    @PostMapping(value = "/visit", consumes = "text/plain")
    void visit(@RequestBody String page) {
        if (!PUBLIC_PAGES.contains(page)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        metrics.counter("journal.public.views", "page", page).increment();
    }

    @PostMapping("/captcha")
    CaptchaService.Challenge challenge(@RequestBody Challenge input, HttpServletRequest request) {
        if (input.action() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return captcha.create(input.action(), request);
    }

    static void requireTerms(String version) {
        if (!VERSION.equals(version)) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED);
        }
    }

    @PostMapping("/accept")
    @Transactional(rollbackFor = Exception.class)
    Map<String, String> accept(@SessionAttribute long owner, @Valid @RequestBody Consent input, HttpSession session)
            throws IOException {
        requireTerms(input.version());
        if (!input.health()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        db.sql("UPDATE accounts SET terms_version = ?, terms_at = now() WHERE id = ? AND terms_version IS DISTINCT FROM ?")
                .params(VERSION, owner, VERSION).update();
        db.sql("""
                INSERT INTO journal_access(owner, version, accepted_at) VALUES (?, ?, now())
                ON CONFLICT (owner) DO UPDATE SET version = excluded.version, accepted_at = now()
                WHERE journal_access.version IS DISTINCT FROM excluded.version
                """).params(owner, VERSION).update();
        if (input.guest() != null) {
            transfer.save(owner, session, input.guest());
            return Map.of("batchId", input.guest().batchId().toString());
        }
        return null;
    }

    @PostMapping("/withdraw")
    @Transactional(noRollbackFor = ResponseStatusException.class)
    void withdraw(@SessionAttribute long owner, @RequestBody Withdrawal input, HttpSession session) {
        if (!input.erase() || input.password() == null || input.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String hash = db.sql("SELECT password_hash FROM accounts WHERE id = ? FOR UPDATE").param(owner)
                .query(String.class).single();
        if (!guard.matches(owner, input.password(), hash)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        db.sql("DELETE FROM journal_access WHERE owner = ?").param(owner).update();
        db.sql("UPDATE accounts SET session_version = session_version + 1 WHERE id = ?").param(owner).update();
        session.invalidate();
    }

    @GetMapping("/export")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    void export(@SessionAttribute long owner, HttpServletResponse response) throws IOException {
        response.setContentType("application/json");
        response.setHeader("Content-Disposition", "attachment; filename=Fitness-Tech.json");
        try (JsonGenerator out = json.createGenerator(response.getOutputStream())) {
            out.writeStartObject();
            out.writeName("account");
            out.writeRawValue(db.sql("""
                    SELECT row_to_json(a)::text FROM (SELECT id, email, nickname, admin, blocked, terms_at, terms_version,
                        google_subject IS NOT NULL AS google_linked FROM accounts WHERE id = ?) a
                    """).param(owner).query(String.class).single());
            for (String table : TABLES) {
                rows(out, table, "SELECT row_to_json(r)::text FROM " + table + " r WHERE owner = ?", owner);
            }
            rows(out, "exercises", """
                    SELECT row_to_json(e)::text FROM exercises e JOIN plans p ON p.id = e.plan_id WHERE p.owner = ?
                    """, owner);
            out.writeEndObject();
        }
    }

    private void rows(JsonGenerator out, String name, String sql, long owner) throws IOException {
        out.writeName(name);
        out.writeStartArray();
        try (var rows = db.sql(sql).param(owner).query(String.class).stream()) {
            var iterator = rows.iterator();
            while (iterator.hasNext()) {
                out.writeRawValue(iterator.next());
            }
        }
        out.writeEndArray();
    }
}
