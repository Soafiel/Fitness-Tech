package pl.journal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

class GoogleIdentityTest {
    private final GoogleIdentity google = new GoogleIdentity("test-client", "test-secret", "http://localhost:8080");

    @Test
    void requiresMatchingNonceAudienceAndIssuer() throws Exception {
        var flow = google.begin();
        var url = google.redirect(flow);
        assertTrue(url.contains("code_challenge_method=S256"));
        assertTrue(url.contains("scope=openid%20email"));
        assertTrue(!url.contains(flow.verifier()) && !url.contains("test-secret"));
        var token = Jwt.withTokenValue("fixture").header("alg", "RS256").subject("123")
                .issuer("https://accounts.google.com").claim("aud", "test-client")
                .claim("email_verified", true).claim("email", "Example@gmail.com")
                .claim("nonce", flow.nonce()).expiresAt(Instant.now().plusSeconds(120));
        assertEquals("example@gmail.com", google.validate(token.build(), flow.nonce()).email());
        assertThrows(ResponseStatusException.class, () -> google.validate(token.build(), "wrong"));
        assertThrows(ResponseStatusException.class, () -> google.validate(token.claim("aud", "wrong").build(), flow.nonce()));
        token.claim("aud", "test-client").issuer("https://invalid.example");
        assertThrows(ResponseStatusException.class, () -> google.validate(token.build(), flow.nonce()));
    }
}
