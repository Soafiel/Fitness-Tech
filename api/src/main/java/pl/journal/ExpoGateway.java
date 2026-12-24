package pl.journal;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

@Service
class ExpoGateway {
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final String key;
    private final ObjectMapper json;

    ExpoGateway(@Value("${MOBILE_PUSH_ENABLED:false}") boolean enabled,
            @Value("${EXPO_ACCESS_TOKEN:}") String key, ObjectMapper json) {
        this.key = enabled ? key.strip() : "";
        this.json = json;
    }

    boolean enabled() {
        return !key.isBlank();
    }

    boolean send(String token) {
        if (!enabled()) {
            return false;
        }
        try {
            var body = json.writeValueAsBytes(Map.of("to", token, "title", "Fitness-Tech",
                    "body", "Twój kalendarz został zaktualizowany.", "sound", "default",
                    "channelId", "fitness-alerts", "ttl", 900));
            var request = HttpRequest.newBuilder(URI.create("https://exp.host/--/api/v2/push/send"))
                    .timeout(Duration.ofSeconds(7)).header("Authorization", "Bearer " + key)
                    .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) {
                return true;
            }
            var data = json.readTree(response.body()).path("data");
            var ticket = data.isArray() ? data.path(0) : data;
            return !"DeviceNotRegistered".equals(ticket.path("details").path("error").asString());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        } catch (IOException | JacksonException error) {
            return true;
        }
        return true;
    }
}
