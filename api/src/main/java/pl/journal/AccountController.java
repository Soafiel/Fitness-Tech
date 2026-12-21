package pl.journal;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.SessionAttribute;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.annotation.JsonAlias;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/auth")
class AccountController {
    private static final Pattern SPECIAL = Pattern.compile("[\\p{P}\\p{S}]");
    private static final String LETTERS = "a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ";
    private static final Pattern NICK = Pattern.compile("[" + LETTERS + "][" + LETTERS + "0-9]*(?:[._][" + LETTERS + "0-9]+)*");
    private final PasswordRecovery recovery;
    private final RegistrationService registrations;
    private final AccountSettings settings;
    private final JdbcClient db;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
    private final LoginGuard guard;

    AccountController(JdbcClient db, RegistrationService registrations, AccountSettings settings,
            PasswordRecovery recovery, LoginGuard guard) {
        this.guard = guard;
        this.recovery = recovery;
        this.registrations = registrations;
        this.settings = settings;
        this.db = db;
    }

    record Credentials(@NotBlank @Email @Size(max = 254) String email,
            @NotBlank @Size(min = 8, max = 72) String password, @Size(max = 20) String nickname, String termsVersion) {
        Credentials {
            if (email != null) {
                email = email.strip().toLowerCase(Locale.ROOT);
            }
            if (password != null && password.getBytes(StandardCharsets.UTF_8).length > 72) {
                throw new IllegalArgumentException();
            }
        }
    }

    record SignIn(@JsonAlias("email") @NotBlank @Size(max = 254) String login,
            @NotBlank @Size(min = 8, max = 72) String password) {
    }

    record Account(long id, String email, String passwordHash, String nickname, long sessionVersion) {
    }

    record Confirmation(@NotNull UUID challenge,
            @NotBlank @jakarta.validation.constraints.Pattern(regexp = "[0-9]{6}") String code) {
    }

    record Resend(@NotNull UUID challenge) {
    }

    record PasswordChange(@NotBlank @Size(max = 72) String currentPassword,
            @NotBlank @Size(max = 72) String newPassword, @NotNull @Size(max = 72) String confirmation) {
    }

    record Profile(String nickname) {
    }

    static void checkNickname(String nickname) {
        if (nickname == null || nickname.length() < 3 || nickname.length() > 20 || !NICK.matcher(nickname).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }

    @GetMapping("/me")
    Map<String, String> current(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || session.getAttribute("owner") == null) {
            return Map.of();
        }
        return db.sql("SELECT email, COALESCE(nickname, '') AS nickname, admin, terms_version, "
                + "(SELECT version FROM journal_access WHERE owner = accounts.id) AS consent FROM accounts WHERE id = ?")
                .param(session.getAttribute("owner"))
                .query((row, index) -> Map.of("email", row.getString("email"), "nickname", row.getString("nickname"),
                        "consent", PrivacyController.VERSION.equals(row.getString("consent")) ? PrivacyController.VERSION : "",
                        "terms", PrivacyController.VERSION.equals(row.getString("terms_version")) ? PrivacyController.VERSION : "",
                        "workoutKey", (String) session.getAttribute("workoutKey"), "role", row.getBoolean("admin") ? "admin" : "user"))
                .optional().orElse(Map.of());
    }

    static boolean validNewPassword(String password) {
        return password.getBytes(StandardCharsets.UTF_8).length <= 72
                && password.codePointCount(0, password.length()) >= 8
                && password.codePoints().anyMatch(c -> Character.getType(c) == Character.UPPERCASE_LETTER)
                && password.codePoints().anyMatch(c -> Character.getType(c) == Character.LOWERCASE_LETTER)
                && password.codePoints().anyMatch(Character::isDigit)
                && SPECIAL.matcher(password).find();
    }

    record Lookup(@Email @Size(max = 254) String email, @Size(max = 20) String nickname) {
    }

    record Availability(Boolean available) {
    }

    static boolean validEmail(String email) {
        return email != null && email.length() <= 254 && email.chars().noneMatch(Character::isISOControl)
                && email.matches("[^@\\s,;<>]+@[^@\\s,;<>]+[.][^@\\s,;<>]+");
    }

    @PostMapping("/availability")
    Availability availability(@Valid @RequestBody Lookup input) {
        if ((input.email() == null) == (input.nickname() == null)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (input.email() != null) {
            String email = input.email().toLowerCase(Locale.ROOT);
            if (!validEmail(email)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            return new Availability(registrations.privateSignup() ? null : !registrations.emailTaken(email));
        }
        checkNickname(input.nickname());
        return new Availability(!registrations.nicknameTaken(input.nickname()));
    }

    @PostMapping("/register")
    @BotCheck("register")
    RegistrationService.Challenge register(@Valid @RequestBody Credentials input) {
        PrivacyController.requireTerms(input.termsVersion());
        checkNickname(input.nickname());
        if (!validNewPassword(input.password()) || !validEmail(input.email())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return registrations.start(input.email(), input.nickname(), encoder.encode(input.password()));
    }

    @PostMapping("/resend")
    @BotCheck("resend")
    void resend(@Valid @RequestBody Resend input) {
        registrations.resend(input.challenge());
    }

    @PostMapping("/verify")
    Map<String, String> verify(@Valid @RequestBody Confirmation input, HttpServletRequest request) {
        var account = registrations.confirm(input.challenge(), input.code());
        var current = start(request, account.id(), account.email(), account.nickname(), 0);
        request.getSession(false).setAttribute("registration", true);
        return current;
    }

    @GetMapping("/nickname/pending")
    AccountSettings.Request pending(@SessionAttribute long owner) {
        return settings.pending(owner);
    }

    @PostMapping("/nickname")
    @BotCheck("nickname")
    AccountSettings.Request nickname(@SessionAttribute long owner, @RequestBody Profile profile) {
        checkNickname(profile.nickname());
        return settings.request(owner, profile.nickname());
    }

    @PostMapping("/nickname/confirm")
    Profile confirmNickname(@SessionAttribute long owner, @Valid @RequestBody Confirmation input) {
        return new Profile(settings.confirm(owner, input.challenge(), input.code()));
    }

    @PostMapping("/password")
    void password(@SessionAttribute long owner, @Valid @RequestBody PasswordChange input, HttpServletRequest request) {
        if (input.currentPassword().getBytes(StandardCharsets.UTF_8).length > 72
                || !validNewPassword(input.newPassword()) || !input.newPassword().equals(input.confirmation())
                || input.currentPassword().equals(input.newPassword())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String hash = db.sql("SELECT password_hash FROM accounts WHERE id = ?").param(owner).query(String.class).single();
        if (!guard.matches(owner, input.currentPassword(), hash)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        long version = settings.changePassword(owner, hash, encoder.encode(input.newPassword()));
        request.changeSessionId();
        request.getSession(false).setAttribute("version", version);
    }

    @PostMapping("/login")
    @BotCheck("login")
    Map<String, String> login(@Valid @RequestBody SignIn input, HttpServletRequest request) {
        String login = input.login().strip().toLowerCase(Locale.ROOT);
        if (input.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        Account account = db.sql("""
                SELECT id, email, password_hash, nickname, session_version FROM accounts
                WHERE NOT blocked AND (email = ? OR nickname_key = ?)
                """).params(login, login).query(Account.class).optional().orElse(null);
        if (!guard.matches(account == null ? null : account.id(), input.password(),
                account == null ? null : account.passwordHash()) || account == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return start(request, account.id(), account.email(), account.nickname(), account.sessionVersion());
    }

    record Recovery(@Email @NotBlank @Size(max = 254) String email) {
    }

    record Reset(@Email @NotBlank @Size(max = 254) String email,
            @NotBlank @jakarta.validation.constraints.Pattern(regexp = "[0-9]{8}") String code,
            @NotBlank @Size(max = 72) String password, @NotNull @Size(max = 72) String confirmation) {
    }

    record Removal(@NotBlank @Size(max = 72) String password, @NotBlank String confirmation) {
    }

    @PostMapping("/forgot")
    @BotCheck("forgot")
    void forgot(@Valid @RequestBody Recovery input) {
        recovery.request(input.email().toLowerCase(Locale.ROOT));
    }

    @PostMapping("/reset")
    void reset(@Valid @RequestBody Reset input) {
        if (!validNewPassword(input.password()) || !input.password().equals(input.confirmation())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        recovery.confirm(input.email().toLowerCase(Locale.ROOT), input.code(), input.password());
    }

    @PostMapping("/delete")
    void delete(@SessionAttribute long owner, @Valid @RequestBody Removal input, HttpServletRequest request) {
        String hash = db.sql("SELECT password_hash FROM accounts WHERE id = ?").param(owner).query(String.class).single();
        if (!input.confirmation().equals("USUŃ") || input.password().getBytes(StandardCharsets.UTF_8).length > 72
                || !guard.matches(owner, input.password(), hash)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (db.sql("DELETE FROM accounts WHERE id = ? AND password_hash = ?").params(owner, hash).update() != 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        logout(request);
    }

    @PostMapping("/logout")
    void logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
    }

    Map<String, String> start(HttpServletRequest request, long id, String email, String nickname, long version) {
        logout(request);
        HttpSession session = request.getSession(true);
        session.setAttribute("owner", id);
        session.setAttribute("workoutKey", UUID.randomUUID().toString());
        session.setAttribute("version", version);
        return current(request);
    }
}
