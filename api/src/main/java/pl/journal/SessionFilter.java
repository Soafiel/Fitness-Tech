package pl.journal;

import java.io.IOException;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

@Component
class SessionFilter extends OncePerRequestFilter {
    private static final Set<String> PUBLIC = Set.of("/api/privacy/info", "/api/privacy/captcha",
            "/api/privacy/visit",
            "/api/auth/availability", "/api/auth/forgot", "/api/auth/reset",
            "/api/auth/login", "/api/auth/logout", "/api/auth/register",
            "/api/auth/resend", "/api/auth/verify", "/api/auth/me", "/api/auth/google/config",
            "/api/auth/google/start", "/api/auth/google/finish", "/api/auth/google/link");
    private final JdbcClient db;

    SessionFilter(JdbcClient db) {
        this.db = db;
    }

    private boolean active(HttpSession session) {
        if (session == null || session.getAttribute("owner") == null) {
            return false;
        }
        return db.sql("SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ? AND NOT blocked AND session_version = ?)")
                .params(session.getAttribute("owner"), session.getAttribute("version")).query(Boolean.class).single();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.setHeader("Cache-Control", "no-store");
        if ("cross-site".equals(request.getHeader("Sec-Fetch-Site"))
                || !"GET".equals(request.getMethod()) && !"1".equals(request.getHeader("X-Journal"))) {
            response.sendError(403);
            return;
        }
        String path = request.getRequestURI();
        HttpSession session = request.getSession(false);
        if (path.startsWith("/actuator/") || path.startsWith("/swagger-ui/") || path.startsWith("/v3/api-docs")) {
            chain.doFilter(request, response);
            return;
        }
        if (!active(session)) {
            if (session != null && session.getAttribute("owner") != null) {
                session.invalidate();
            }
            if (!PUBLIC.contains(path)) {
                response.sendError(401);
                return;
            }
        }
        chain.doFilter(request, response);
    }
}
