package pl.journal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
class RegistrationMail {
    private final JavaMailSenderImpl sender = new JavaMailSenderImpl();
    private final String from;
    private final UsageLimits limits;

    RegistrationMail(@Value("${SMTP_HOST:smtp.gmail.com}") String host, @Value("${SMTP_PORT:587}") int port,
            @Value("${SMTP_USER:}") String user, @Value("${SMTP_PASSWORD:}") String password,
            @Value("${SMTP_FROM:}") String from, UsageLimits limits) {
        this.limits = limits;
        this.from = from.strip();
        sender.setHost(host.strip());
        sender.setPort(port);
        sender.setUsername(user.strip());
        sender.setPassword(password.replace(" ", ""));
        sender.setDefaultEncoding("UTF-8");
        var options = sender.getJavaMailProperties();
        options.setProperty("mail.smtp.connectiontimeout", "5000");
        options.setProperty("mail.smtp.timeout", "8000");
        options.setProperty("mail.smtp.writetimeout", "8000");
        options.setProperty("mail.smtp.auth", "true");
        options.setProperty("mail.smtp.starttls.enable", "true");
        options.setProperty("mail.smtp.starttls.required", "true");
        options.setProperty("mail.smtp.ssl.checkserveridentity", "true");
    }

    void send(String email, String code) {
        deliver(email, "Fitness-Tech – potwierdź adres e-mail", """
                Twój kod do utworzenia konta w Fitness-Tech to %s.

                Wpisz go w aplikacji w ciągu 15 minut. Nikomu nie udostępniaj kodu.
                Jeśli to nie Ty zakładasz konto, zignoruj tę wiadomość.
                """.formatted(code));
    }

    void sendNickname(String email, String nickname, String code) {
        deliver(email, "Fitness-Tech – potwierdź zmianę nicku", """
                Twój kod do zmiany nicku w Fitness-Tech to %s.

                Nowy nick to %s. Wpisz kod w aplikacji w ciągu 15 minut.
                Nikomu nie udostępniaj kodu. Jeśli to nie Ty zlecasz zmianę, zignoruj wiadomość.
                """.formatted(code, nickname));
    }

    void sendRecovery(String email, String code) {
        deliver(email, "Fitness-Tech – odzyskaj dostęp", """
                Kod do ustawienia nowego hasła w Fitness-Tech to %s.

                Kod jest ważny 15 minut. Nie udostępniaj go nikomu.
                Jeśli to nie Ty prosisz o zmianę, zignoruj tę wiadomość.
                """.formatted(code));
    }

    private void deliver(String email, String subject, String text) {
        if (from.isBlank() || sender.getUsername().isBlank() || sender.getPassword().isBlank()
                || from.equals("twojemail@gmail.com") || sender.getUsername().equals("twojemail@gmail.com")
                || sender.getPassword().equals("wygenerowane_haslo_aplikacji")) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        limits.email(email);
        SimpleMailMessage mail = new SimpleMailMessage();
        mail.setFrom(from);
        mail.setTo(email);
        mail.setSubject(subject);
        mail.setText(text);
        try {
            sender.send(mail);
        } catch (MailException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
