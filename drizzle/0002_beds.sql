CREATE TABLE beds (id INTEGER PRIMARY KEY, room INTEGER NOT NULL REFERENCES rooms(number), position INTEGER NOT NULL CHECK(position IN (1,2)), UNIQUE(room,position));
--> statement-breakpoint
INSERT INTO beds(id,room,position) SELECT number*10+1,number,1 FROM rooms UNION ALL SELECT number*10+2,number,2 FROM rooms WHERE capacity=2;
--> statement-breakpoint
CREATE TRIGGER room_seed_beds AFTER INSERT ON rooms BEGIN
 INSERT INTO beds VALUES(NEW.number*10+1,NEW.number,1);
 INSERT INTO beds SELECT NEW.number*10+2,NEW.number,2 WHERE NEW.capacity=2;
END;
--> statement-breakpoint
CREATE TABLE bed_assignments (stay_id TEXT PRIMARY KEY REFERENCES stays(id), bed_id INTEGER NOT NULL REFERENCES beds(id), assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, released_at TEXT);
--> statement-breakpoint
CREATE UNIQUE INDEX bed_active_unique ON bed_assignments(bed_id) WHERE released_at IS NULL;
--> statement-breakpoint
INSERT INTO bed_assignments(stay_id,bed_id) SELECT id,room*10+ROW_NUMBER() OVER(PARTITION BY room ORDER BY created_at,id) FROM stays WHERE status='active';
--> statement-breakpoint
CREATE TRIGGER bed_allocate AFTER INSERT ON stays WHEN NEW.status='active' BEGIN
 INSERT INTO bed_assignments(stay_id,bed_id) VALUES(NEW.id,(SELECT b.id FROM beds b WHERE b.room=NEW.room AND NOT EXISTS(SELECT 1 FROM bed_assignments a WHERE a.bed_id=b.id AND a.released_at IS NULL) ORDER BY b.position LIMIT 1));
END;
--> statement-breakpoint
CREATE TRIGGER bed_release AFTER UPDATE OF status ON stays WHEN OLD.status='active' AND NEW.status='completed' BEGIN
 UPDATE bed_assignments SET released_at=CURRENT_TIMESTAMP WHERE stay_id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER bed_stay_immutable BEFORE UPDATE OF room,guest_id,status ON stays WHEN NEW.room<>OLD.room OR NEW.guest_id<>OLD.guest_id OR (OLD.status='completed' AND NEW.status='active') BEGIN
 SELECT RAISE(ABORT,'STAY_IMMUTABLE');
END;
--> statement-breakpoint
CREATE INDEX guest_stay_history ON stays(guest_id,start);
--> statement-breakpoint
CREATE INDEX guest_booking_history ON bookings(guest_id,start);
--> statement-breakpoint
CREATE TRIGGER guest_active_guard BEFORE INSERT ON stays WHEN NEW.status='active' AND EXISTS(SELECT 1 FROM stays WHERE guest_id=NEW.guest_id AND status='active') BEGIN
 SELECT RAISE(ABORT,'GUEST_ACTIVE');
END;
