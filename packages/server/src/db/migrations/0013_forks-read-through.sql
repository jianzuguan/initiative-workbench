ALTER TABLE `sessions` ADD `forked_from_seq` integer;--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `closed_at`;--> statement-breakpoint
CREATE INDEX `inbox_items_session` ON `inbox_items` (`session_id`);--> statement-breakpoint
CREATE INDEX `session_worktrees_worktree` ON `session_worktrees` (`worktree_id`);