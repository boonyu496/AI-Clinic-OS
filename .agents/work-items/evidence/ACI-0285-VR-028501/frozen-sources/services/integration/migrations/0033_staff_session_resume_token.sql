-- ACI-0212: opaque resume token hash for HttpOnly staff session cookies.
-- Old rows stay nullable until the staff member logs in again.
-- Rollback: DROP INDEX staff_session_resume_hash_uidx;
--           ALTER TABLE staff_session DROP COLUMN resume_token_hash;

ALTER TABLE staff_session
  ADD COLUMN resume_token_hash CHAR(64);

CREATE UNIQUE INDEX staff_session_resume_hash_uidx
  ON staff_session (resume_token_hash)
  WHERE resume_token_hash IS NOT NULL;
