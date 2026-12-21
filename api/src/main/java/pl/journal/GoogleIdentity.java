package pl.journal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@Service
class GoogleIdentity {
    private final String client;
    private final String secret;
    private final String callback;
    private final SecureRandom random = new SecureRandom();
    private final NimbusJwtDecoder decoder = NimbusJwtDecoder
            .withJwkSetUri("https://www.googleapis.com/oauth2/v3/certs").jwsAlgorithm(SignatureAlgorithm.RS256).build();

    GoogleIdentity(@Value("${GOOGLE_CLIENT_ID:}") String client, @Value("${GOOGLE_CLIENT_SECRET:}") String secret,
            @Value("${APP_URL:http://localhost:8080}") String url) {
        this.client = client;
        this.secret = secret;
        callback = url.replaceAll("/+$", "") + "/auth/google/callback";
    }

    record Flow(String state, String verifier, String nonce, Instant expires) {
    }

    record Identity(String subject, String email, boolean authoritative) {
    }

    boolean enabled() {
        return !client.isBlank() && !secret.isBlank();
    }

    private String randomKey() {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    Flow begin() {
        if (!enabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        return new Flow(randomKey(), randomKey(), randomKey(), Instant.now().plusSeconds(600));
    }

    String redirect(Flow flow) throws java.security.NoSuchAlgorithmException {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(flow.verifier().getBytes(StandardCharsets.US_ASCII));
        return UriComponentsBuilder.fromUriString("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("client_id", client).queryParam("redirect_uri", callback)
                .queryParam("response_type", "code").queryParam("scope", "openid email")
                .queryParam("state", flow.state()).queryParam("nonce", flow.nonce())
                .queryParam("code_challenge", Base64.getUrlEncoder().withoutPadding().encodeToString(hash))
                .queryParam("code_challenge_method", "S256").build().encode().toUriString();
    }

    Identity exchange(Flow flow, String code) {
        var data = new LinkedMultiValueMap<String, String>();
        data.set("client_id", client);
        data.set("client_secret", secret);
        data.set("grant_type", "authorization_code");
        data.set("code", code);
        data.set("redirect_uri", callback);
        data.set("code_verifier", flow.verifier());
        try {
            var result = RestClient.create().post().uri("https://oauth2.googleapis.com/token")
                    .body(data).retrieve().body(Map.class);
            if (result != null && result.get("id_token") instanceof String token) {
                return validate(decoder.decode(token), flow.nonce());
            }
        } catch (RestClientException | JwtException | IllegalArgumentException error) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
        }
        throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
    }

    Identity validate(Jwt token, String nonce) {
        String email = token.getClaimAsString("email");
        String issuer = token.getClaimAsString("iss");
        String subject = token.getSubject();
        String presenter = token.getClaimAsString("azp");
        if (!enabled() || issuer == null || !Set.of("accounts.google.com", "https://accounts.google.com").contains(issuer)
                || token.getExpiresAt() == null || !token.getExpiresAt().isAfter(Instant.now())
                || token.getAudience() == null || !token.getAudience().contains(client)
                || ((presenter != null || token.getAudience().size() > 1) && !client.equals(presenter))
                || !nonce.equals(token.getClaimAsString("nonce")) || subject == null || subject.isBlank()
                || subject.length() > 255 || !Boolean.TRUE.equals(token.getClaimAsBoolean("email_verified"))
                || email == null || email.length() > 254 || !AccountController.validEmail(email)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        email = email.toLowerCase(Locale.ROOT);
        String domain = token.getClaimAsString("hd");
        return new Identity(subject, email, email.endsWith("@gmail.com") || domain != null && !domain.isBlank());
    }
}
