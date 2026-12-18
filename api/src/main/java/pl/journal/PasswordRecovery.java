package pl.journal;

import java.security.SecureRandom;
import java.util.Locale;

import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Async;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class PasswordRecovery {
    private final JdbcClient db;
    private final RegistrationMail mail;
    private final SecureRandom random = new SecureRandom();
    private final BCryptPasswordEncoder codes = new BCryptPasswordEncoder(10);
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(12);

    PasswordRecovery(JdbcClient db, RegistrationMail mail) {
        this.db = db;
        this.mail = mail;
    }

    record Reset(long owner, String codeHash, String passwordHash) {
    }

    @Scheduled(fixedDelay = 300000)
    void expire() {
        db.sql("DELETE FROM password_resets WHERE sent_at <= now() - interval '15 minutes'").update();
    }

    @Async
    @Transactional
    public void request(String email) {
        var owner = db.sql("SELECT id FROM accounts WHERE email = ? AND NOT blocked FOR UPDATE")
                .param(email).query(Long.class).optional();
        if (owner.isEmpty()) {
            return;
        }
        String code = String.format(Locale.ROOT, "%08d", random.nextInt(100_000_000));
        int changed = db.sql("""
                INSERT INTO password_resets(owner, code_hash) VALUES (?, ?)
                ON CONFLICT (owner) DO UPDATE SET code_hash = excluded.code_hash, sent_at = now(), attempts = 0
                WHERE password_resets.sent_at <= now() - interval '60 seconds'
                """).params(owner.get(), codes.encode(code)).update();
        if (changed > 0) {
            try {
                mail.sendRecovery(email, code);
            } catch (ResponseStatusException exception) {
                db.sql("DELETE FROM password_resets WHERE owner = ?").param(owner.get()).update();
                LoggerFactory.getLogger(PasswordRecovery.class).warn("Password reset email delivery failed");
            }
        }
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    void confirm(String email, String code, String password) {
        var owner = db.sql("SELECT id FROM accounts WHERE email = ? AND NOT blocked FOR UPDATE")
                .param(email).query(Long.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE));
        var request = db.sql("""
                SELECT owner, code_hash, password_hash FROM password_resets JOIN accounts ON accounts.id = owner
                WHERE owner = ? AND attempts < 5 AND sent_at > now() - interval '15 minutes' FOR UPDATE
                """).param(owner).query(Reset.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.GONE));
        if (!codes.matches(code, request.codeHash())) {
            db.sql("UPDATE password_resets SET attempts = attempts + 1 WHERE owner = ?").param(owner).update();
            throw new ResponseStatusException(HttpStatus.GONE);
        }
        if (passwords.matches(password, request.passwordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        db.sql("UPDATE accounts SET password_hash = ?, session_version = session_version + 1 WHERE id = ?")
                .params(passwords.encode(password), owner).update();
        db.sql("DELETE FROM nickname_changes WHERE owner = ?").param(owner).update();
        db.sql("DELETE FROM login_attempts WHERE owner = ?").param(owner).update();
        db.sql("DELETE FROM password_resets WHERE owner = ?").param(owner).update();
    }
}
