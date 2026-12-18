package pl.journal;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.UUID;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class AccountSettings {
    private final JdbcClient db;
    private final RegistrationMail mail;
    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder codes = new BCryptPasswordEncoder(10);

    AccountSettings(JdbcClient db, RegistrationMail mail) {
        this.db = db;
        this.mail = mail;
    }

    record Request(UUID challenge, String proposed, int retryAfter) {
    }

    record Pending(String nickname, String codeHash) {
    }

    @Scheduled(fixedDelay = 300000)
    void expire() {
        db.sql("DELETE FROM nickname_changes WHERE sent_at <= now() - interval '15 minutes'").update();
    }

    Request pending(long owner) {
        return db.sql("""
                SELECT challenge, nickname AS proposed,
                    greatest(0, ceil(extract(epoch FROM sent_at + interval '60 seconds' - now())))::int AS retry_after
                FROM nickname_changes WHERE owner = ? AND attempts < 5 AND sent_at > now() - interval '15 minutes'
                """).param(owner).query(Request.class).optional().orElse(null);
    }

    @Transactional
    Request request(long owner, String nickname) {
        String email = db.sql("SELECT email FROM accounts WHERE id = ? AND nickname IS DISTINCT FROM ? FOR UPDATE")
                .params(owner, nickname).query(String.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST));
        if (db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE nickname_key = ? AND id <> ?)")
                .params(nickname.toLowerCase(Locale.ROOT), owner).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY);
        }

        UUID challenge = UUID.randomUUID();
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        int updated = db.sql("""
                INSERT INTO nickname_changes(owner, challenge, nickname, code_hash) VALUES (?, ?, ?, ?)
                ON CONFLICT (owner) DO UPDATE SET challenge = excluded.challenge, nickname = excluded.nickname,
                    code_hash = excluded.code_hash, sent_at = now(), attempts = 0
                WHERE nickname_changes.sent_at <= now() - interval '60 seconds'
                """).params(owner, challenge, nickname, codes.encode(code)).update();
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        mail.sendNickname(email, nickname, code);
        return new Request(challenge, nickname, 60);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    String confirm(long owner, UUID challenge, String code) {
        db.sql("SELECT id FROM accounts WHERE id = ? FOR UPDATE").param(owner).query(Long.class).single();
        Pending pending = db.sql("""
                SELECT nickname, code_hash FROM nickname_changes
                WHERE owner = ? AND challenge = ? AND sent_at > now() - interval '15 minutes'
                    AND attempts < 5 FOR UPDATE
                """).params(owner, challenge).query(Pending.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE));
        if (!codes.matches(code, pending.codeHash())) {
            int attempts = db.sql("UPDATE nickname_changes SET attempts = attempts + 1 WHERE owner = ? RETURNING attempts")
                    .param(owner).query(Integer.class).single();
            throw new ResponseStatusException(attempts == 5 ? HttpStatus.GONE : HttpStatus.BAD_REQUEST);
        }
        try {
            db.sql("UPDATE accounts SET nickname = ? WHERE id = ?").params(pending.nickname(), owner).update();
        } catch (DuplicateKeyException exception) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY);
        }
        db.sql("DELETE FROM nickname_changes WHERE owner = ?").param(owner).update();
        return pending.nickname();
    }

    @Transactional
    long changePassword(long owner, String previousHash, String newHash) {
        long version = db.sql("""
                UPDATE accounts SET password_hash = ?, session_version = session_version + 1
                WHERE id = ? AND password_hash = ? RETURNING session_version
                """).params(newHash, owner, previousHash).query(Long.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        db.sql("DELETE FROM nickname_changes WHERE owner = ?").param(owner).update();
        db.sql("DELETE FROM password_resets WHERE owner = ?").param(owner).update();
        db.sql("DELETE FROM login_attempts WHERE owner = ?").param(owner).update();
        return version;
    }
}
