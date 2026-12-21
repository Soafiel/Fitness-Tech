package pl.journal;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@Service
class Turnstile {
    private final String site;
    private final String secret;
    private final String host;
    private final ObjectMapper json;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    Turnstile(@Value("${TURNSTILE_SITE_KEY:}") String site, @Value("${TURNSTILE_SECRET_KEY:}") String secret,
            @Value("${APP_URL:http://localhost:8080}") String url, ObjectMapper json) {
        this.site = site.strip();
        this.secret = secret.strip();
        host = URI.create(url).getHost();
        this.json = json;
    }

    String siteKey() {
        return site;
    }

    boolean configured() {
        return host != null && !site.isEmpty() && !secret.isEmpty()
                && !site.matches("[123]x0{10,}.*") && !secret.matches("[123]x0{10,}.*");
    }

    boolean verify(String action, String id, String response) {
        try {
            var data = json.writeValueAsBytes(Map.of("secret", secret, "response", response));
            var request = HttpRequest.newBuilder(URI.create("https://challenges.cloudflare.com/turnstile/v0/siteverify"))
                    .timeout(Duration.ofSeconds(6)).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(data)).build();
            var result = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            return result.statusCode() == 200 && valid(json.readTree(result.body()), action, id);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return false;
        } catch (java.io.IOException | RuntimeException error) {
            return false;
        }
    }

    boolean valid(JsonNode result, String action, String id) {
        return result != null && result.path("success").isBoolean() && result.path("success").booleanValue()
                && host.equalsIgnoreCase(result.path("hostname").asText())
                && action.equals(result.path("action").asText()) && id.equals(result.path("cdata").asText());
    }
}
