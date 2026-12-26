-- =============================================================================
-- NutriVedha Migration 005: Align ai_requests with conversational AI storage
-- Ensures conversation prompts (assistant/sign-language) can be persisted on
-- databases created from the legacy snapshot where input_text was omitted.
-- Idempotent and additive.
-- =============================================================================

ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS input_text TEXT;
ALTER TABLE ai_requests ADD COLUMN IF NOT EXISTS conversation_id UUID;
CREATE INDEX IF NOT EXISTS idx_ai_requests_conversation ON ai_requests(conversation_id);
