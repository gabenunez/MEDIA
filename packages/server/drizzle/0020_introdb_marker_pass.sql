ALTER TABLE `movie_files` ADD `markers_introdb_analyzed_mtime_ms` integer;
--> statement-breakpoint
ALTER TABLE `movie_files` ADD `markers_introdb_analyzer_version` integer;
--> statement-breakpoint
ALTER TABLE `tv_episodes` ADD `markers_introdb_analyzed_mtime_ms` integer;
--> statement-breakpoint
ALTER TABLE `tv_episodes` ADD `markers_introdb_analyzer_version` integer;
--> statement-breakpoint
UPDATE `movie_files`
SET `markers_analyzer_version` = 3
WHERE `markers_analyzer_version` = 2;
--> statement-breakpoint
UPDATE `tv_episodes`
SET `markers_analyzer_version` = 3
WHERE `markers_analyzer_version` = 2;
--> statement-breakpoint
UPDATE `tv_episodes`
SET `markers_intro_analyzer_version` = 4
WHERE `markers_intro_analyzer_version` = 3;
--> statement-breakpoint
UPDATE `playback_markers`
SET `algorithm_version` = 3
WHERE `kind` = 'credits' AND `algorithm_version` = 2;
--> statement-breakpoint
UPDATE `playback_markers`
SET `algorithm_version` = 4
WHERE `kind` = 'intro' AND `algorithm_version` = 3;
