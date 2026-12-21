package pl.journal;

import java.util.Locale;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class UsageLimits {
    private final JdbcClient db;
    private final int total;
    private final int daily;
    private final int personal;
    private final int mail;
    private final int recipient;
    private final int signups;

    UsageLimits(JdbcClient db, @Value("${AI_TOTAL_LIMIT:0}") int total, @Value("${AI_DAILY_LIMIT:10}") int daily,
            @Value("${AI_USER_DAILY_LIMIT:2}") int personal, @Value("${MAIL_DAILY_LIMIT:50}") int mail,
            @Value("${MAIL_RECIPIENT_LIMIT:5}") int recipient, @Value("${SIGNUP_DAILY_LIMIT:20}") int signups) {
        this.db = db;
        this.total = total;
        this.daily = daily;
        this.personal = personal;
        this.mail = mail;
        this.recipient = recipient;
        this.signups = signups;
    }

    private void take(String scope, String subject, String period, int limit) {
        take(scope, subject, period, limit, 1);
    }

    private void take(String scope, String subject, String period, int limit, int amount) {
        if (amount < 1 || amount > limit || db.sql("""
                INSERT INTO usage_limits(scope, subject, period_start, used)
                VALUES (?, ?, CASE WHEN ? = 'all' THEN 'epoch'::timestamptz ELSE date_trunc(?, now(), 'UTC') END, ?)
                ON CONFLICT (scope, subject, period_start) DO UPDATE SET used = usage_limits.used + EXCLUDED.used
                WHERE usage_limits.used <= ?
                """).params(scope, subject, period, period, amount, limit - amount).update() != 1) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
    }

    boolean enabled() {
        return total > 0 && daily > 0 && personal > 0;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void photo(long owner) {
        take("ai_total", "*", "all", total);
        take("ai_day", "*", "day", daily);
        take("ai_account", Long.toString(owner), "day", personal);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void email(String address) {
        take("mail", "*", "day", mail);
        String normalized = address.toLowerCase(Locale.ROOT);
        int split = normalized.lastIndexOf('@');
        String domain = normalized.substring(split + 1);
        if (domain.equals("gmail.com") || domain.equals("googlemail.com")) {
            normalized = normalized.substring(0, split).split("[+]", 2)[0].replace(".", "") + "@gmail.com";
        }
        String id = db.sql("""
                SELECT encode(sha256(convert_to((now() AT TIME ZONE 'UTC')::date::text || ?, 'UTF8')), 'hex')
                """).param(normalized).query(String.class).single();
        take("recipient", id, "day", recipient);
    }

    @Transactional
    void signup() {
        take("signup", "*", "day", signups);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void push(long owner) {
        take("push", "*", "day", 250);
        take("push_account", Long.toString(owner), "hour", 3);
    }

    void write(long owner) {
        writes(owner, 1);
    }

    void writes(long owner, int amount) {
        take("writes", Long.toString(owner), "day", 1500, amount);
    }

    @Scheduled(fixedDelay = 3600000)
    void clean() {
        db.sql("DELETE FROM usage_limits WHERE scope <> 'ai_total' AND period_start < now() - interval '48 hours'")
                .update();
    }
}
