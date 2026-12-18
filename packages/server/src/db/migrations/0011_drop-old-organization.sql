DROP TABLE `directions`;--> statement-breakpoint
DROP TABLE `features`;--> statement-breakpoint
DROP TABLE `groups`;--> statement-breakpoint
DROP TABLE `initiatives`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`engine` text NOT NULL,
	`engine_session_id` text,
	`title` text NOT NULL,
	`cwd` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`closed_at` text,
	`work_item_id` text,
	`order` integer DEFAULT 0 NOT NULL,
	`kind` text DEFAULT 'main' NOT NULL,
	`parent_id` text,
	`archived_at` text,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_sessions`("id", "engine", "engine_session_id", "title", "cwd", "status", "created_at", "closed_at", "work_item_id", "order", "kind", "parent_id", "archived_at") SELECT "id", "engine", "engine_session_id", "title", "cwd", "status", "created_at", "closed_at", "work_item_id", "order", "kind", "parent_id", "archived_at" FROM `sessions`;--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `sessions_parent` ON `sessions` (`parent_id`);--> statement-breakpoint
CREATE TABLE `__new_work_items` (
	`id` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`repo_id` text NOT NULL,
	`worktree_id` text,
	`branch` text NOT NULL,
	`stacked_on_work_item_id` text,
	`pr_number` integer,
	`pr_url` text,
	`pr_state` text,
	`pr_checked_at` text,
	`order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`repo_id`) REFERENCES `repos`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`worktree_id`) REFERENCES `worktrees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`stacked_on_work_item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_work_items`("id", "node_id", "repo_id", "worktree_id", "branch", "stacked_on_work_item_id", "pr_number", "pr_url", "pr_state", "pr_checked_at", "order") SELECT "id", "node_id", "repo_id", "worktree_id", "branch", "stacked_on_work_item_id", "pr_number", "pr_url", "pr_state", "pr_checked_at", "order" FROM `work_items`;--> statement-breakpoint
DROP TABLE `work_items`;--> statement-breakpoint
ALTER TABLE `__new_work_items` RENAME TO `work_items`;--> statement-breakpoint
CREATE INDEX `nodes_parent` ON `nodes` (`parent_id`);