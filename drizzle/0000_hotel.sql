CREATE TABLE staff (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('developer','admin')), enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), identity TEXT UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE UNIQUE INDEX one_developer ON staff(role) WHERE role='developer';
--> statement-breakpoint
CREATE TABLE rooms (number INTEGER PRIMARY KEY, floor INTEGER NOT NULL CHECK(floor BETWEEN 2 AND 8), category TEXT NOT NULL CHECK(category IN ('suite','single','double')), capacity INTEGER NOT NULL CHECK(capacity IN (1,2)), room_count INTEGER NOT NULL CHECK(room_count IN (1,2)), CHECK(CAST(number / 100 AS INTEGER)=floor));
--> statement-breakpoint
CREATE TABLE guests (id TEXT PRIMARY KEY, name TEXT NOT NULL CHECK(length(name) BETWEEN 2 AND 100), gender TEXT NOT NULL CHECK(gender IN ('male','female')), phone TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE bookings (id TEXT PRIMARY KEY, room INTEGER NOT NULL REFERENCES rooms(number), guest_id TEXT NOT NULL REFERENCES guests(id), people INTEGER NOT NULL CHECK(people IN (1,2)), start TEXT NOT NULL, end TEXT NOT NULL CHECK(end>start), purpose TEXT NOT NULL CHECK(purpose IN ('business','private')), status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','cancelled','checked_in')), created_by TEXT NOT NULL REFERENCES staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE stays (id TEXT PRIMARY KEY, room INTEGER NOT NULL REFERENCES rooms(number), guest_id TEXT NOT NULL REFERENCES guests(id), group_id TEXT NOT NULL, booking_id TEXT REFERENCES bookings(id), start TEXT NOT NULL, end TEXT NOT NULL CHECK(end>start), purpose TEXT NOT NULL CHECK(purpose IN ('business','private')), sharing INTEGER NOT NULL DEFAULT 0 CHECK(sharing IN (0,1)), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed')), checked_out_at TEXT, created_by TEXT NOT NULL REFERENCES staff(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE audit (id TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES staff(id), action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE INDEX booking_dates ON bookings(room,status,start,end);
--> statement-breakpoint
CREATE INDEX stay_dates ON stays(room,status,start,end);
--> statement-breakpoint
CREATE TABLE checkin_claims (booking_id TEXT PRIMARY KEY REFERENCES bookings(id), group_id TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE TRIGGER checkin_claim_guard BEFORE INSERT ON checkin_claims BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bookings WHERE id=NEW.booking_id AND status='reserved') THEN RAISE(ABORT,'BOOKING_CHANGED') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_guard_insert BEFORE INSERT ON bookings WHEN NEW.status='reserved' BEGIN
 SELECT CASE WHEN NEW.people>(SELECT capacity FROM rooms WHERE number=NEW.room) THEN RAISE(ABORT,'ROOM_CAPACITY') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room=NEW.room AND b.id<>NEW.id AND b.status='reserved' AND b.start<NEW.end AND b.end>NEW.start) OR EXISTS(SELECT 1 FROM stays s WHERE s.room=NEW.room AND s.status='active' AND s.start<NEW.end AND max(s.end,date('now','+3 hours','+1 day'))>NEW.start) THEN RAISE(ABORT,'BOOKING_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER stay_guard_insert BEFORE INSERT ON stays WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM stays s WHERE s.room=NEW.room AND s.status='active' AND s.id<>NEW.id)>=(SELECT capacity FROM rooms WHERE number=NEW.room) THEN RAISE(ABORT,'ROOM_CAPACITY') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM stays s JOIN guests g ON g.id=s.guest_id WHERE s.room=NEW.room AND s.status='active' AND s.id<>NEW.id AND s.group_id<>NEW.group_id AND (s.sharing=0 OR NEW.sharing=0 OR g.gender<>(SELECT gender FROM guests WHERE id=NEW.guest_id))) THEN RAISE(ABORT,'SHARING_CONFLICT') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room=NEW.room AND b.status='reserved' AND b.start<NEW.end AND b.end>NEW.start) THEN RAISE(ABORT,'BOOKING_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_guard_update BEFORE UPDATE ON bookings WHEN NEW.status='reserved' BEGIN
 SELECT CASE WHEN NEW.people>(SELECT capacity FROM rooms WHERE number=NEW.room) THEN RAISE(ABORT,'ROOM_CAPACITY') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room=NEW.room AND b.id<>NEW.id AND b.status='reserved' AND b.start<NEW.end AND b.end>NEW.start) OR EXISTS(SELECT 1 FROM stays s WHERE s.room=NEW.room AND s.status='active' AND s.start<NEW.end AND max(s.end,date('now','+3 hours','+1 day'))>NEW.start) THEN RAISE(ABORT,'BOOKING_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER stay_guard_update BEFORE UPDATE ON stays WHEN NEW.status='active' BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM stays s WHERE s.room=NEW.room AND s.status='active' AND s.id<>NEW.id)>=(SELECT capacity FROM rooms WHERE number=NEW.room) THEN RAISE(ABORT,'ROOM_CAPACITY') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM stays s JOIN guests g ON g.id=s.guest_id WHERE s.room=NEW.room AND s.status='active' AND s.id<>NEW.id AND s.group_id<>NEW.group_id AND (s.sharing=0 OR NEW.sharing=0 OR g.gender<>(SELECT gender FROM guests WHERE id=NEW.guest_id))) THEN RAISE(ABORT,'SHARING_CONFLICT') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room=NEW.room AND b.status='reserved' AND b.start<NEW.end AND b.end>NEW.start) THEN RAISE(ABORT,'BOOKING_CONFLICT') END;
END;
