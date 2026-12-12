ALTER TABLE credentials ADD COLUMN iterations INTEGER NOT NULL DEFAULT 100000;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN session_id TEXT;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN agent TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DELETE FROM sessions;
--> statement-breakpoint
CREATE UNIQUE INDEX session_public_id ON sessions(session_id);
--> statement-breakpoint
CREATE TABLE security_events(id TEXT PRIMARY KEY, staff_id TEXT REFERENCES staff(id), event TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE rate_limits(bucket TEXT PRIMARY KEY, window INTEGER NOT NULL, hits INTEGER NOT NULL);
--> statement-breakpoint
CREATE TRIGGER security_events_no_update BEFORE UPDATE ON security_events BEGIN SELECT RAISE(ABORT,'AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE TRIGGER security_events_no_delete BEFORE DELETE ON security_events BEGIN SELECT RAISE(ABORT,'AUDIT_IMMUTABLE'); END;
--> statement-breakpoint
CREATE VIEW v_security_statistics AS SELECT event,count(*) count FROM security_events GROUP BY event;
--> statement-breakpoint
CREATE VIEW v_locked_accounts AS SELECT s.id,s.name,c.locked_until FROM staff s JOIN credentials c ON c.staff_id=s.id WHERE c.locked_until>unixepoch()*1000;
--> statement-breakpoint
CREATE VIEW v_active_sessions AS SELECT staff_id,session_id,last_seen,expires_at,agent FROM sessions WHERE expires_at>unixepoch()*1000 AND last_seen>unixepoch()*1000-1800000;
