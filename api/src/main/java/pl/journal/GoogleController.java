package pl.journal;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/auth/google")
class GoogleController {
    private final GoogleIdentity google;
    private final JdbcClient db;
    private final AccountController accounts;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
    private final LoginGuard guard;
    private final UsageLimits limits;

    GoogleController(GoogleIdentity google, JdbcClient db, AccountController accounts, LoginGuard guard,
            UsageLimits limits) {
        this.limits = limits;
        this.guard = guard;
        this.google = google;
        this.db = db;
        this.accounts = accounts;
    }

    record Callback(@NotBlank @Size(max = 4096) String code, @NotBlank @Size(max = 100) String state) {
    }

    record Proof(GoogleIdentity.Identity identity, boolean existing, Instant expires) {
    }

    record Link(@NotBlank @Size(max = 72) String password, @Size(max = 20) String nickname,
            @Size(max = 72) String confirmation, String termsVersion) {
    }

    record User(long id, String email, String passwordHash, String nickname, long sessionVersion) {
    }

    @GetMapping("/config")
    Map<String, Boolean> config() {
        return Map.of("enabled", google.enabled());
    }

    @PostMapping("/start")
    @BotCheck("google")
    Map<String, String> start(HttpServletRequest request) throws java.security.NoSuchAlgorithmException {
        var flow = google.begin();
        HttpSession session = request.getSession();
        if (session.getAttribute("owner") != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        session.setMaxInactiveInterval(600);
        session.removeAttribute("proof");
        session.setAttribute("flow", flow);
        return Map.of("url", google.redirect(flow));
    }

    @PostMapping("/finish")
    Map<String, ?> finish(@Valid @RequestBody Callback input, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute("flow") instanceof GoogleIdentity.Flow flow)
                || !flow.expires().isAfter(Instant.now()) || !flow.state().equals(input.state())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        session.removeAttribute("flow");
        var identity = google.exchange(flow, input.code());
        var user = db.sql("""
                SELECT id, email, password_hash, nickname, session_version FROM accounts
                WHERE google_subject = ? AND NOT blocked
                """).param(identity.subject()).query(User.class).optional();
        if (user.isPresent()) {
            return login(request, user.get());
        }
        boolean existing = db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE email = ?)")
                .param(identity.email()).query(Boolean.class).single();
        if (!existing && !identity.authoritative()) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED);
        }
        session.setAttribute("proof", new Proof(identity, existing, Instant.now().plusSeconds(300)));
        return Map.of("pending", true, "existing", existing, "email", identity.email());
    }

    @PostMapping("/link")
    Map<String, String> link(@Valid @RequestBody Link input, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute("proof") instanceof Proof proof)
                || !proof.expires().isAfter(Instant.now()) || input.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.GONE);
        }
        var identity = proof.identity();
        try {
            if (proof.existing()) {
                var user = db.sql("""
                        SELECT id, email, password_hash, nickname, session_version FROM accounts
                        WHERE email = ? AND NOT blocked AND google_subject IS NULL
                        """).param(identity.email()).query(User.class).optional()
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
                if (!guard.matches(user.id(), input.password(), user.passwordHash())) {
                    throw new ResponseStatusException(HttpStatus.FORBIDDEN);
                }
                if (db.sql("""
                        UPDATE accounts SET google_subject = ? WHERE id = ? AND google_subject IS NULL
                        AND NOT blocked AND session_version = ?
                        """).params(identity.subject(), user.id(), user.sessionVersion()).update() != 1) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT);
                }
                return login(request, user);
            }
            PrivacyController.requireTerms(input.termsVersion());
            AccountController.checkNickname(input.nickname());
            if (!AccountController.validNewPassword(input.password()) || !input.password().equals(input.confirmation())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            limits.signup();
            var user = db.sql("""
                    INSERT INTO accounts (email, password_hash, nickname, google_subject, terms_version, terms_at)
                    VALUES (?, ?, ?, ?, ?, now())
                    RETURNING id, email, password_hash, nickname, session_version
                    """).params(identity.email(), encoder.encode(input.password()), input.nickname(), identity.subject(), PrivacyController.VERSION)
                    .query(User.class).single();
            return login(request, user);
        } catch (DuplicateKeyException conflict) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    private Map<String, String> login(HttpServletRequest request, User user) {
        return accounts.start(request, user.id(), user.email(), user.nickname(), user.sessionVersion());
    }
}
