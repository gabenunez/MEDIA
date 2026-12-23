ALTER TABLE `tv_episodes` ADD `markers_analyzed_mtime_ms` integer;
--> statement-breakpoint
ALTER TABLE `tv_episodes` ADD `markers_analyzer_version` integer;
--> statement-breakpoint
ALTER TABLE `movie_files` ADD `markers_analyzed_mtime_ms` integer;
--> statement-breakpoint
ALTER TABLE `movie_files` ADD `markers_analyzer_version` integer;
--> statement-breakpoint
CREATE TABLE `playback_markers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_type` text NOT NULL,
	`file_id` integer NOT NULL,
	`kind` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`skip_to_ms` integer NOT NULL,
	`confidence` real NOT NULL,
	`source` text NOT NULL,
	`algorithm_version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playback_markers_file_kind_unique` ON `playback_markers` (`file_type`,`file_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `playback_markers_file_idx` ON `playback_markers` (`file_type`,`file_id`);
