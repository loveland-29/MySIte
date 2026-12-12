-- Previous experimental plaintext enrollments must be re-enrolled.
DELETE FROM recovery_codes WHERE staff_id IN (SELECT staff_id FROM two_factor_auth WHERE secret NOT LIKE 'v1:%');
--> statement-breakpoint
DELETE FROM sessions WHERE staff_id IN (SELECT staff_id FROM two_factor_auth WHERE secret NOT LIKE 'v1:%');
--> statement-breakpoint
DELETE FROM two_factor_auth WHERE secret NOT LIKE 'v1:%';
--> statement-breakpoint
CREATE TRIGGER mfa_encrypted_insert BEFORE INSERT ON two_factor_auth WHEN NEW.secret NOT LIKE 'v1:%' BEGIN SELECT RAISE(ABORT,'MFA_ENCRYPTION_REQUIRED'); END;
--> statement-breakpoint
CREATE TRIGGER mfa_encrypted_update BEFORE UPDATE OF secret ON two_factor_auth WHEN NEW.secret NOT LIKE 'v1:%' BEGIN SELECT RAISE(ABORT,'MFA_ENCRYPTION_REQUIRED'); END;
