-- Legacy session rows store bearer credentials in plaintext. Revoke every
-- pre-cutover session and replace the credential with a unique non-secret marker.
UPDATE "sessions"
SET "refreshToken" = 'legacy-revoked:' || "id",
    "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP);
