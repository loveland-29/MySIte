CREATE TABLE two_factor_auth(staff_id TEXT PRIMARY KEY REFERENCES staff(id), secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)), last_step INTEGER NOT NULL DEFAULT -1);
--> statement-breakpoint
CREATE TABLE recovery_codes(staff_id TEXT NOT NULL REFERENCES staff(id), code_hash TEXT NOT NULL, PRIMARY KEY(staff_id,code_hash));
--> statement-breakpoint
CREATE TABLE role_denials(role TEXT NOT NULL, permission TEXT NOT NULL, PRIMARY KEY(role,permission), CHECK(role IN('manager','admin','housekeeper','technician','accountant')));
