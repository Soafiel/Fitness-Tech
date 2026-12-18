package pl.journal;

import java.time.LocalDate;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

record HistoryPage(LocalDate from, LocalDate to, LocalDate beforeDay, Long beforeId, Integer limit) {
    static final String RANGE = """
             WHERE owner = :owner AND day BETWEEN :first AND :last
             AND (day, id) < (:cursor, :id)
            """;
    static final String ORDER = " ORDER BY day DESC, id DESC LIMIT :size";

    JdbcClient.StatementSpec bind(JdbcClient.StatementSpec query, long owner) {
        int size = limit == null ? 250 : limit;
        if (size < 1 || size > 500 || (beforeDay == null) != (beforeId == null)
                || beforeId != null && beforeId < 1 || from != null && to != null && from.isAfter(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        LocalDate end = to == null ? LocalDate.of(9999, 12, 31) : to;
        return query.param("owner", owner).param("first", from == null ? LocalDate.of(1, 1, 1) : from)
                .param("last", end).param("cursor", beforeDay == null ? end : beforeDay)
                .param("id", beforeId == null ? Long.MAX_VALUE : beforeId).param("size", size);
    }
}
