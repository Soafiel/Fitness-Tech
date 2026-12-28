UPDATE accounts SET admin = true, session_version = session_version + 1
WHERE email = lower(:'email') AND NOT blocked AND NOT admin
RETURNING id, nickname;
