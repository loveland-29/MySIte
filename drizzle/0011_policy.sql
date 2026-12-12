CREATE TABLE security_policy(id INTEGER PRIMARY KEY CHECK(id=1), login_limit INTEGER NOT NULL CHECK(login_limit BETWEEN 3 AND 10), idle_minutes INTEGER NOT NULL CHECK(idle_minutes BETWEEN 5 AND 60), session_hours INTEGER NOT NULL CHECK(session_hours BETWEEN 1 AND 24), api_limit INTEGER NOT NULL CHECK(api_limit BETWEEN 30 AND 240));
INSERT INTO security_policy VALUES(1,5,30,8,120);
