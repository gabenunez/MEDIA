CREATE TABLE `profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`avatar_color` text DEFAULT 'cyan' NOT NULL,
	`is_child` integer DEFAULT false NOT NULL,
	`movie_rating_limit` text DEFAULT 'NC-17' NOT NULL,
	`tv_rating_limit` text DEFAULT 'TV-MA' NOT NULL,
	`hide_unrated` integer DEFAULT false NOT NULL,
	`pin_hash` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `profiles` (`id`, `name`, `avatar_color`, `is_child`, `movie_rating_limit`, `tv_rating_limit`, `hide_unrated`, `pin_hash`, `created_at`, `updated_at`) VALUES (1, 'Main', 'cyan', 0, 'NC-17', 'TV-MA', 0, NULL, strftime('%s', 'now'), strftime('%s', 'now'));
--> statement-breakpoint
CREATE TABLE `profile_title_exclusions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`profile_id` integer NOT NULL,
	`media_item_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_title_exclusions_profile_media_unique` ON `profile_title_exclusions` (`profile_id`,`media_item_id`);
--> statement-breakpoint
CREATE INDEX `profile_title_exclusions_profile_idx` ON `profile_title_exclusions` (`profile_id`);
--> statement-breakpoint
CREATE TABLE `profile_watched_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`profile_id` integer NOT NULL,
	`media_item_id` integer NOT NULL,
	`watched_at` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_item_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_watched_items_profile_media_unique` ON `profile_watched_items` (`profile_id`,`media_item_id`);
--> statement-breakpoint
CREATE INDEX `profile_watched_items_profile_idx` ON `profile_watched_items` (`profile_id`);
--> statement-breakpoint
ALTER TABLE `media_items` ADD `content_rating` text;
--> statement-breakpoint
ALTER TABLE `watch_progress` ADD `profile_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE INDEX `watch_progress_profile_updated_idx` ON `watch_progress` (`profile_id`,`updated_at`);
--> statement-breakpoint
CREATE INDEX `watch_progress_profile_item_lookup_idx` ON `watch_progress` (`profile_id`,`item_type`,`item_id`);
--> statement-breakpoint
ALTER TABLE `favorites` ADD `profile_id` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
DROP INDEX `favorites_media_item_id_unique`;
--> statement-breakpoint
CREATE UNIQUE INDEX `favorites_profile_media_unique` ON `favorites` (`profile_id`,`media_item_id`);
--> statement-breakpoint
CREATE INDEX `favorites_profile_created_idx` ON `favorites` (`profile_id`,`created_at`);
--> statement-breakpoint
INSERT INTO `profile_watched_items` (`profile_id`, `media_item_id`, `watched_at`) SELECT 1, `id`, `watched_at` FROM `media_items` WHERE `watched_at` IS NOT NULL;
