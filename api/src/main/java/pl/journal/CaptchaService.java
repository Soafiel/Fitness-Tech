package pl.journal;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import jakarta.servlet.http.HttpServletRequest;

@Service
class CaptchaService {
    private static final Set<String> ACTIONS = Set.of("login", "register", "resend", "forgot", "nickname", "google", "photo");
    private final SecureRandom random = new SecureRandom();
    private final Turnstile turnstile;
    private final boolean local;

    CaptchaService(Turnstile turnstile, @Value("${CAPTCHA_MODE:local}") String mode,
            @Value("${COOKIE_SECURE:false}") boolean secure) {
        this.turnstile = turnstile;
        local = "local".equals(mode);
        if (local ? secure : !"turnstile".equals(mode) || !turnstile.configured()) {
            throw new IllegalStateException("Configure CAPTCHA_MODE and real Turnstile keys for HTTPS");
        }
    }

    record Ticket(String action, String id, String answer, Instant expires, AtomicBoolean used) {
    }

    record Challenge(String id, String question, String siteKey) {
    }

    Challenge create(String action, HttpServletRequest request) {
        if (!ACTIONS.contains(action)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        var session = request.getSession();
        if (session.getAttribute("owner") == null) {
            session.setMaxInactiveInterval(600);
        }
        int a = random.nextInt(20) + 1;
        int b = random.nextInt(10) + 1;
        String id = UUID.randomUUID().toString();
        session.setAttribute("captcha", new Ticket(action, id, Integer.toString(a + b), Instant.now().plusSeconds(300),
                new AtomicBoolean()));
        return new Challenge(id, local ? a + " + " + b : null, local ? null : turnstile.siteKey());
    }

    void check(String action, HttpServletRequest request) {
        var session = request.getSession(false);
        String response = request.getHeader("X-Captcha-Response");
        if (session == null || !(session.getAttribute("captcha") instanceof Ticket ticket)
                || !ticket.id().equals(request.getHeader("X-Captcha-Id")) || !ticket.action().equals(action)
                || !ticket.expires().isAfter(Instant.now()) || !ticket.used().compareAndSet(false, true)
                || response == null || response.isBlank() || response.length() > 2048
                || !(local ? ticket.answer().equals(response) : turnstile.verify(action, ticket.id(), response))) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED);
        }
    }
}
