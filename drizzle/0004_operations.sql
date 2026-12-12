CREATE TABLE cleaning_tasks(id TEXT PRIMARY KEY, room INTEGER NOT NULL REFERENCES rooms(number), status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done')), assignee TEXT REFERENCES staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, completed_by TEXT REFERENCES staff(id));
CREATE UNIQUE INDEX cleaning_open ON cleaning_tasks(room) WHERE status='pending';
CREATE TABLE maintenance_requests(id TEXT PRIMARY KEY, room INTEGER NOT NULL REFERENCES rooms(number), description TEXT NOT NULL CHECK(length(description) BETWEEN 2 AND 500), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done')), assignee TEXT REFERENCES staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, completed_by TEXT REFERENCES staff(id));
CREATE UNIQUE INDEX maintenance_open ON maintenance_requests(room) WHERE status='open';
CREATE TRIGGER cleaning_after_checkout AFTER UPDATE OF status ON stays WHEN OLD.status='active' AND NEW.status='completed' AND NOT EXISTS(SELECT 1 FROM stays WHERE room=NEW.room AND status='active') BEGIN
 INSERT OR IGNORE INTO cleaning_tasks(id,room) VALUES(lower(hex(randomblob(16))),NEW.room);
END;
CREATE TRIGGER maintenance_empty BEFORE INSERT ON maintenance_requests WHEN NEW.status='open' AND EXISTS(SELECT 1 FROM stays WHERE room=NEW.room AND status='active') BEGIN SELECT RAISE(ABORT,'MAINTENANCE_OCCUPIED'); END;
CREATE TRIGGER room_ready BEFORE INSERT ON stays WHEN NEW.status='active' AND (EXISTS(SELECT 1 FROM cleaning_tasks WHERE room=NEW.room AND status='pending') OR EXISTS(SELECT 1 FROM maintenance_requests WHERE room=NEW.room AND status='open')) BEGIN SELECT RAISE(ABORT,'ROOM_NOT_READY'); END;
CREATE TRIGGER maintenance_booking BEFORE INSERT ON bookings WHEN NEW.status='reserved' AND EXISTS(SELECT 1 FROM maintenance_requests WHERE room=NEW.room AND status='open') BEGIN SELECT RAISE(ABORT,'ROOM_NOT_READY'); END;
