ALTER TABLE `sessions` ADD `forked_from_id` text;--> statement-breakpoint
-- By hand from here: every chat and terminal gets a node with its own id, so parents, collapsed rows and links to it still hold.
UPDATE `sessions` SET `forked_from_id` = `parent_id` WHERE `kind` IN ('branch', 'temp');--> statement-breakpoint
-- After the nodes already in the same place, in the sessions' own order (as the tree drew them).
INSERT INTO `nodes` (`id`, `parent_id`, `name`, `order`, `cwd`, `created_at`, `archived_at`)
	SELECT `id`, `parent_id`, `title`, `order` + 1000000, NULL, `created_at`, `archived_at` FROM `sessions`;--> statement-breakpoint
-- Live chats and terminals whose place was archived or is missing used to show in Unsorted; they move to the top level,
-- bringing what sits under them. Their row is the highest one still live below the place that went.
CREATE TABLE `__shown` AS
	WITH RECURSIVE `shown`(`id`) AS (
		SELECT `id` FROM `nodes` WHERE `parent_id` IS NULL AND `archived_at` IS NULL
		UNION
		SELECT `nodes`.`id` FROM `nodes` JOIN `shown` ON `nodes`.`parent_id` = `shown`.`id` WHERE `nodes`.`archived_at` IS NULL
	)
	SELECT `id` FROM `shown`;--> statement-breakpoint
CREATE TABLE `__stranded` AS
	SELECT `id`, `parent_id` FROM `sessions` WHERE `archived_at` IS NULL AND `id` NOT IN (SELECT `id` FROM `__shown`);--> statement-breakpoint
UPDATE `nodes` SET `parent_id` = NULL, `order` = `order` + 1000000 WHERE `id` IN (
	SELECT `id` FROM `__stranded` WHERE `parent_id` IS NULL OR `parent_id` NOT IN (SELECT `id` FROM `__stranded`)
);--> statement-breakpoint
DROP TABLE `__shown`;--> statement-breakpoint
DROP TABLE `__stranded`;--> statement-breakpoint
UPDATE `nodes` SET `order` = `ranked`.`rank` FROM (
	SELECT `id` AS `rid`, row_number() OVER (PARTITION BY `parent_id` ORDER BY `order`, `created_at`) - 1 AS `rank` FROM `nodes`
) AS `ranked` WHERE `ranked`.`rid` = `nodes`.`id`;--> statement-breakpoint
-- A terminal is what a node holds, not a kind of chat.
UPDATE `sessions` SET `kind` = 'main', `view` = 'terminal' WHERE `kind` = 'terminal';
