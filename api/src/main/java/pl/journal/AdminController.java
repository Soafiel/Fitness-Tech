package pl.journal;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

@RestController
@RequestMapping("/api/admin/users")
class AdminController {
    private final JdbcClient db;

    AdminController(JdbcClient db) {
        this.db = db;
    }

    record User(long id, String nickname, boolean admin, boolean blocked) {
    }

    record Access(@NotNull Boolean blocked) {
    }

    private void authorize(long owner) {
        if (!db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND admin AND NOT blocked)")
                .param(owner).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
    }

    @GetMapping
    List<User> users(@SessionAttribute long owner) {
        authorize(owner);
        return db.sql("SELECT id, nickname, admin, blocked FROM accounts ORDER BY id DESC").query(User.class).list();
    }

    @PostMapping("/{id}")
    @Transactional
    User update(@SessionAttribute long owner, @PathVariable long id, @Valid @RequestBody Access access) {
        authorize(owner);
        var user = db.sql("""
                UPDATE accounts SET blocked = ?, session_version = session_version + 1
                WHERE id = ? AND NOT admin AND id <> ? RETURNING id, nickname, admin, blocked
                """).params(access.blocked(), id, owner).query(User.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        db.sql("DELETE FROM nickname_changes WHERE owner = ?").param(id).update();
        db.sql("DELETE FROM password_resets WHERE owner = ?").param(id).update();
        return user;
    }
}
