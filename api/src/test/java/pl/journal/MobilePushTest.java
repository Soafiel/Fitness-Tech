package pl.journal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class MobilePushTest {
    private static final String PATH = "/api/mobile/push";

    @Autowired
    MockMvc http;

    @Autowired
    JdbcClient db;

    @MockitoBean
    ExpoGateway gateway;

    @Autowired
    MobilePush push;

    @Test
    void defaultsOff() {
        assertFalse(new ExpoGateway(false, UUID.randomUUID().toString(), new ObjectMapper()).enabled());
        assertFalse(new ExpoGateway(true, "", new ObjectMapper()).enabled());
    }

    @Autowired
    UsageLimits limits;

    @Test
    void hourlyLimitBelongsToTheAccount() {
        long owner = Long.MAX_VALUE;
        limits.push(owner);
        limits.push(owner);
        limits.push(owner);
        var blocked = assertThrows(ResponseStatusException.class, () -> limits.push(owner));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, blocked.getStatusCode());
        limits.push(owner - 1);
    }

    private MockHttpSession session(long owner) {
        var session = new MockHttpSession();
        session.setAttribute("owner", owner);
        session.setAttribute("version", 0L);
        return session;
    }

    @Test
    void onlySubscribedSessionReceivesCalendarChanges() throws Exception {
        String token = "ExpoPushToken[" + UUID.randomUUID() + "]";
        String body = "{\"value\":\"" + token + "\"}";
        long owner = db.sql("INSERT INTO accounts(email, password_hash) VALUES (?, 'fixture') RETURNING id")
                .param(UUID.randomUUID() + "@example.invalid").query(Long.class).single();
        var phone = session(owner);
        var web = session(owner);
        try {
            http.perform(get(PATH)).andExpect(status().isUnauthorized());
            http.perform(get(PATH).session(phone)).andExpect(status().isForbidden());
            db.sql("INSERT INTO journal_access(owner, version, accepted_at) VALUES (?, ?, now())")
                    .params(owner, PrivacyController.VERSION).update();
            http.perform(put(PATH).session(phone).header("X-Journal", "1").contentType("application/json").content(body))
                    .andExpect(status().isServiceUnavailable());
            when(gateway.enabled()).thenReturn(true);
            when(gateway.send(token)).thenReturn(true);
            http.perform(put(PATH).session(phone).header("X-Journal", "1").contentType("application/json")
                    .content("{\"value\":\"invalid\"}")).andExpect(status().isBadRequest());
            http.perform(put(PATH).session(phone).header("X-Journal", "1").contentType("application/json").content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.subscribed").value(true));
            http.perform(get(PATH).session(web)).andExpect(jsonPath("$.subscribed").value(false));
            http.perform(delete(PATH).session(web).header("X-Journal", "1")).andExpect(status().isOk());
            verify(gateway, never()).send(token);
            long plan = db.sql("INSERT INTO plans(owner, name) VALUES (?, 'A') RETURNING id")
                    .param(owner).query(Long.class).single();
            http.perform(post("/api/schedule").session(web).header("X-Journal", "1").contentType("application/json")
                    .content("{\"day\":\"2026-12-20\",\"planId\":" + plan + "}")).andExpect(status().isOk());
            verify(gateway, timeout(5000)).send(token);
            http.perform(delete(PATH).session(phone).header("X-Journal", "1")).andExpect(status().isOk());
            http.perform(get(PATH).session(phone)).andExpect(jsonPath("$.subscribed").value(false));
            http.perform(put(PATH).session(phone).header("X-Journal", "1").contentType("application/json").content(body))
                    .andExpect(status().isOk());
            phone.invalidate();
            push.scheduled(new MobilePush.Scheduled(owner));
            verify(gateway, org.mockito.Mockito.after(300).times(1)).send(token);
        } finally {
            db.sql("DELETE FROM accounts WHERE id = ?").param(owner).update();
        }
    }
}
