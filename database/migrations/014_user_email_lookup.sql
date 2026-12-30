-- Member 1: login, registration and OTP look users up by LOWER(email), which no index covered.
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
