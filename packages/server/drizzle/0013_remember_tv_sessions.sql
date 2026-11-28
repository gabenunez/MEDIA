CREATE TABLE `tv_sessions` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `legacy_expires_at` integer,
  `revoked` integer DEFAULT 0 NOT NULL
);
