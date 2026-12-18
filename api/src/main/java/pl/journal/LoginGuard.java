package pl.journal;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

@Service
class LoginGuard {
    private final JdbcClient db;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
    private final String fallback = encoder.encode("invalid");

    LoginGuard(JdbcClient db) {
        this.db = db;
    }

    boolean matches(Long owner, String password, String hash) {
        boolean allowed = owner != null && db.sql("""
                INSERT INTO login_attempts(owner, attempts) VALUES (?, 1)
                ON CONFLICT (owner) DO UPDATE SET
                    attempts = CASE WHEN login_attempts.started_at <= now() - interval '10 minutes'
                        THEN 1 ELSE login_attempts.attempts + 1 END,
                    started_at = CASE WHEN login_attempts.started_at <= now() - interval '10 minutes'
                        THEN now() ELSE login_attempts.started_at END
                WHERE login_attempts.attempts < 6 OR login_attempts.started_at <= now() - interval '10 minutes'
                """).param(owner).update() == 1;
        if (!encoder.matches(password, allowed ? hash : fallback) || !allowed) {
            return false;
        }
        db.sql("DELETE FROM login_attempts WHERE owner = ?").param(owner).update();
        return true;
    }

    @Scheduled(fixedDelay = 600000)
    void expire() {
        db.sql("DELETE FROM login_attempts WHERE started_at <= now() - interval '10 minutes'").update();
    }
}
