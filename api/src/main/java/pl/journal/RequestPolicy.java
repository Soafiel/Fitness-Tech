package pl.journal;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Configuration
class RequestPolicy implements WebMvcConfigurer, HandlerInterceptor {
    private final CaptchaService captcha;
    private final UsageLimits limits;
    private final JdbcClient db;

    RequestPolicy(CaptchaService captcha, UsageLimits limits, JdbcClient db) {
        this.captcha = captcha;
        this.limits = limits;
        this.db = db;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/**");
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod method)) {
            return true;
        }
        BotCheck check = method.getMethodAnnotation(BotCheck.class);
        if (check != null) {
            captcha.check(check.value(), request);
        }
        var type = method.getBeanType();
        if (type == AccountController.class || type == GoogleController.class || type == PrivacyController.class
                || type == AdminController.class) {
            return true;
        }
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute("owner") instanceof Long owner)
                || !db.sql("SELECT EXISTS(SELECT 1 FROM journal_access WHERE owner = ? AND version = ?)")
                        .params(owner, PrivacyController.VERSION).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if ("POST".equals(request.getMethod()) || "PUT".equals(request.getMethod())) {
            limits.write(owner);
        }
        return true;
    }
}
