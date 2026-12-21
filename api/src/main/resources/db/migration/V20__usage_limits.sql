CREATE TABLE usage_limits (
    scope VARCHAR(24) NOT NULL,
    subject VARCHAR(64) NOT NULL,
    period_start TIMESTAMPTZ NOT NULL,
    used INTEGER NOT NULL CHECK (used > 0),
    PRIMARY KEY (scope, subject, period_start)
);

CREATE INDEX usage_expiry ON usage_limits(period_start) WHERE scope <> 'ai_total';
