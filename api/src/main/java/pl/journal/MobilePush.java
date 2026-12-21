package pl.journal;

import java.util.concurrent.ConcurrentHashMap;

import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Async;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpSession;
import jakarta.servlet.http.HttpSessionBindingEvent;
import jakarta.servlet.http.HttpSessionBindingListener;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

@RestController
@RequestMapping("/api/mobile/push")
class MobilePush {
    private static final String KEY = "mobilePush";
    private final ConcurrentHashMap<Long, Subscription> devices = new ConcurrentHashMap<>();
    private final ExpoGateway gateway;
    private final UsageLimits limits;
    private final JdbcClient db;

    MobilePush(ExpoGateway gateway, UsageLimits limits, JdbcClient db) {
        this.gateway = gateway;
        this.limits = limits;
        this.db = db;
    }

    record Token(@NotNull @Pattern(regexp = "Expo(nent)?PushToken\\[[A-Za-z0-9_-]{10,180}\\]") String value) {
        @Override
        public String toString() {
            return "Token[redacted]";
        }
    }

    record Status(boolean enabled, boolean subscribed) {
    }

    record Scheduled(long owner) {
    }

    private final class Subscription implements HttpSessionBindingListener {
        private final long owner;
        private final long version;
        private final String token;

        Subscription(long owner, long version, String token) {
            this.owner = owner;
            this.version = version;
            this.token = token;
        }

        @Override
        public void valueUnbound(HttpSessionBindingEvent event) {
            devices.remove(owner, this);
        }
    }

    @GetMapping
    Status status(@SessionAttribute long owner, HttpSession session) {
        var device = devices.get(owner);
        return new Status(gateway.enabled(), device != null && device == session.getAttribute(KEY));
    }

    @PutMapping
    synchronized Status subscribe(@SessionAttribute long owner, @SessionAttribute long version, HttpSession session,
            @Valid @RequestBody Token input) {
        if (!gateway.enabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        var device = new Subscription(owner, version, input.value());
        devices.values().removeIf(previous -> previous.token.equals(input.value()));
        devices.put(owner, device);
        try {
            session.setAttribute(KEY, device);
        } catch (IllegalStateException invalid) {
            devices.remove(owner, device);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return status(owner, session);
    }

    @DeleteMapping
    void unsubscribe(HttpSession session) {
        session.removeAttribute(KEY);
    }

    @Async
    @EventListener
    void scheduled(Scheduled event) {
        var device = devices.get(event.owner());
        if (device == null || !gateway.enabled()) {
            return;
        }
        if (!db.sql("""
                SELECT EXISTS(SELECT 1 FROM accounts a JOIN journal_access j ON j.owner = a.id
                    WHERE a.id = ? AND NOT a.blocked AND a.session_version = ? AND j.version = ?)
                """).params(device.owner, device.version, PrivacyController.VERSION).query(Boolean.class).single()) {
            devices.remove(device.owner, device);
            return;
        }
        try {
            limits.push(device.owner);
        } catch (ResponseStatusException limited) {
            return;
        }
        if (devices.get(device.owner) == device && !gateway.send(device.token)) {
            devices.remove(device.owner, device);
        }
    }
}
