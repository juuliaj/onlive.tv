CREATE TABLE IF NOT EXISTS live_session (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    genre VARCHAR(50) NOT NULL DEFAULT 'General',
    stream_key VARCHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    thumbnail_url VARCHAR(1024),
    content_id UUID REFERENCES content (content_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    CONSTRAINT chk_live_session_status CHECK (
        status IN ('pending', 'live', 'ended', 'failed')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_session_stream_key ON live_session (stream_key);
CREATE INDEX IF NOT EXISTS idx_live_session_owner_id ON live_session (owner_id);
CREATE INDEX IF NOT EXISTS idx_live_session_status ON live_session (status);
