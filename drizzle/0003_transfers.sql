CREATE TABLE stay_transfers (id TEXT PRIMARY KEY, old_stay_id TEXT NOT NULL UNIQUE REFERENCES stays(id), new_stay_id TEXT NOT NULL UNIQUE REFERENCES stays(id), actor TEXT NOT NULL REFERENCES staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TRIGGER stay_transfer_guard BEFORE INSERT ON stay_transfers BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM stays a JOIN stays b ON b.id=NEW.new_stay_id WHERE a.id=NEW.old_stay_id AND a.status='completed' AND b.status='active' AND a.guest_id=b.guest_id AND a.room<>b.room) THEN RAISE(ABORT,'TRANSFER_CHANGED') END;
END;
