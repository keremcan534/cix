-- Sign in with Apple (auth.mjs POST /api/auth/apple, apple.mjs): an Apple account is a sign-in identity like a
-- Google account: subject = Apple's stable user id (`sub`), email = the address Apple gave (a private relay
-- address when the person hid theirs; empty when Apple left it out), kept for support only. PK (provider,
-- subject): one account per Apple account; UNIQUE (provider, user_id): one Apple account per account. Account
-- deletion removes the row (social.mjs), as for Google. (216–226 are taken by another open change.)
ALTER TABLE auth_identities DROP CONSTRAINT auth_identities_provider_check;
ALTER TABLE auth_identities ADD CONSTRAINT auth_identities_provider_check CHECK (provider IN ('google', 'email', 'apple'));
