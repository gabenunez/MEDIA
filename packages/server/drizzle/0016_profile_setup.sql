ALTER TABLE `profiles` ADD `is_configured` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
UPDATE `profiles`
SET `is_configured` = 0
WHERE `id` = 1
  AND `name` = 'Main'
  AND `avatar_color` = 'cyan'
  AND `is_child` = 0
  AND `movie_rating_limit` = 'NC-17'
  AND `tv_rating_limit` = 'TV-MA'
  AND `hide_unrated` = 0
  AND `pin_hash` IS NULL
  AND (SELECT COUNT(*) FROM `profiles`) = 1;
