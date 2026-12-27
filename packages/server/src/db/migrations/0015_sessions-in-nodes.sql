PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`engine` text NOT NULL,
	`engine_session_id` text,
	`cwd` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`work_item_id` text,
	`kind` text DEFAULT 'main' NOT NULL,
	`forked_from_id` text,
	`forked_from_seq` integer,
	`view` text DEFAULT 'chat' NOT NULL,
	`terminal_mark` text,
	FOREIGN KEY (`id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_sessions`("id", "engine", "engine_session_id", "cwd", "status", "created_at", "work_item_id", "kind", "forked_from_id", "forked_from_seq", "view", "terminal_mark") SELECT "id", "engine", "engine_session_id", "cwd", "status", "created_at", "work_item_id", "kind", "forked_from_id", "forked_from_seq", "view", "terminal_mark" FROM `sessions`;--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;