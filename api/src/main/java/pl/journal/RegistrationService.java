package pl.journal;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class RegistrationService {
    private final JdbcClient db;
    private final RegistrationMail mail;
    private final UsageLimits limits;
    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder codes = new BCryptPasswordEncoder(10);

    private final boolean privateSignup;

    RegistrationService(JdbcClient db, RegistrationMail mail, UsageLimits limits,
            @Value("${PRIVATE_SIGNUP:false}") boolean privateSignup) {
        this.privateSignup = privateSignup;
        this.db = db;
        this.mail = mail;
        this.limits = limits;
    }

    boolean privateSignup() {
        return privateSignup;
    }

    record Challenge(UUID challenge) {
    }

    record Pending(String email, String nickname, String passwordHash, String codeHash, String termsVersion) {
    }

    record Verified(long id, String email, String nickname) {
    }

    private String code() {
        return String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
    }

    @Scheduled(fixedDelay = 300000)
    void expire() {
        db.sql("DELETE FROM registrations WHERE sent_at <= now() - interval '15 minutes'").update();
    }

    boolean emailTaken(String email) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE email = ?)")
                .param(email).query(Boolean.class).single();
    }

    boolean nicknameTaken(String nickname) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE nickname_key = ?)")
                .param(nickname.toLowerCase(Locale.ROOT)).query(Boolean.class).single();
    }

    @Transactional
    Challenge start(String email, String nickname, String passwordHash) {
        if (!privateSignup && emailTaken(email)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        if (nicknameTaken(nickname)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY);
        }

        UUID challenge = UUID.randomUUID();
        String code = code();
        int updated = db.sql("""
                INSERT INTO registrations(challenge, email, nickname, password_hash, code_hash, terms_version)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT (email) DO UPDATE SET challenge = excluded.challenge,
                    nickname = excluded.nickname, password_hash = excluded.password_hash,
                    terms_version = excluded.terms_version,
                    code_hash = excluded.code_hash, sent_at = now(), attempts = 0
                WHERE registrations.sent_at <= now() - interval '60 seconds'
                """).params(challenge, email, nickname, passwordHash, codes.encode(code), PrivacyController.VERSION).update();
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        mail.send(email, code);
        return new Challenge(challenge);
    }

    @Transactional
    void resend(UUID challenge) {
        String code = code();
        String email = db.sql("""
                UPDATE registrations SET code_hash = ?, sent_at = now(), attempts = 0
                WHERE challenge = ? AND sent_at <= now() - interval '60 seconds'
                    AND sent_at > now() - interval '15 minutes'
                RETURNING email
                """).params(codes.encode(code), challenge).query(String.class).optional().orElseThrow(() ->
                        new ResponseStatusException(active(challenge) ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.GONE));
        mail.send(email, code);
    }

    private boolean active(UUID challenge) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM registrations
                WHERE challenge = ? AND sent_at > now() - interval '15 minutes')
                """).param(challenge).query(Boolean.class).single();
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    Verified confirm(UUID challenge, String code) {
        Pending input = db.sql("""
                SELECT email, nickname, password_hash, code_hash, terms_version FROM registrations
                WHERE challenge = ? AND sent_at > now() - interval '15 minutes' AND attempts < 5
                FOR UPDATE
                """).param(challenge).query(Pending.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE));
        if (!codes.matches(code, input.codeHash())) {
            int attempts = db.sql("UPDATE registrations SET attempts = attempts + 1 WHERE challenge = ? RETURNING attempts")
                    .param(challenge).query(Integer.class).single();
            throw new ResponseStatusException(attempts == 5 ? HttpStatus.GONE : HttpStatus.BAD_REQUEST);
        }

        db.sql("DELETE FROM registrations WHERE challenge = ?").param(challenge).update();
        if (emailTaken(input.email())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        PrivacyController.requireTerms(input.termsVersion());
        limits.signup();
        return db.sql("""
                INSERT INTO accounts(email, nickname, password_hash, terms_version, terms_at) VALUES (?, ?, ?, ?, now())
                ON CONFLICT DO NOTHING RETURNING id, email, nickname
                """).params(input.email(), input.nickname(), input.passwordHash(), input.termsVersion()).query(Verified.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY));
    }
}
