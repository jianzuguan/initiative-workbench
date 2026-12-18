CREATE TABLE `nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`order` integer DEFAULT 0 NOT NULL,
	`cwd` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
INSERT INTO `nodes`("id", "parent_id", "name", "order", "cwd", "created_at", "archived_at") SELECT "id", NULL, "name", "order", "cwd", "created_at", "archived_at" FROM `initiatives`;--> statement-breakpoint
INSERT INTO `nodes`("id", "parent_id", "name", "order", "cwd", "created_at", "archived_at") SELECT "id", "initiative_id", "name", "order", NULL, "created_at", "archived_at" FROM `directions`;--> statement-breakpoint
INSERT INTO `nodes`("id", "parent_id", "name", "order", "cwd", "archived_at") SELECT "id", coalesce("parent_group_id", "initiative_id"), "name", "order", NULL, "archived_at" FROM `groups`;--> statement-breakpoint
INSERT INTO `nodes`("id", "parent_id", "name", "order", "cwd", "created_at", "archived_at") SELECT "id", coalesce("direction_id", "initiative_id"), "name", "order", NULL, "created_at", NULL FROM `features`;
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_work_items` (
	`id` text PRIMARY KEY NOT NULL,
	`feature_id` text,
	`node_id` text,
	`repo_id` text NOT NULL,
	`worktree_id` text,
	`branch` text NOT NULL,
	`stacked_on_work_item_id` text,
	`pr_number` integer,
	`pr_url` text,
	`pr_state` text,
	`pr_checked_at` text,
	`order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`repo_id`) REFERENCES `repos`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`worktree_id`) REFERENCES `worktrees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stacked_on_work_item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_work_items`("id", "feature_id", "node_id", "repo_id", "worktree_id", "branch", "stacked_on_work_item_id", "pr_number", "pr_url", "pr_state", "pr_checked_at", "order") SELECT "id", "feature_id", "feature_id", "repo_id", "worktree_id", "branch", "stacked_on_work_item_id", "pr_number", "pr_url", "pr_state", "pr_checked_at", "order" FROM `work_items`;--> statement-breakpoint
DROP TABLE `work_items`;--> statement-breakpoint
ALTER TABLE `__new_work_items` RENAME TO `work_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `sessions` ADD `parent_id` text;;--> statement-breakpoint
UPDATE `sessions` SET `parent_id` = coalesce(`parent_session_id`, `feature_id`, `group_id`, `direction_id`, `initiative_id`);
