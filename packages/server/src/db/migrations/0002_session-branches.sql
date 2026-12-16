ALTER TABLE `sessions` ADD `kind` text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `parent_session_id` text REFERENCES sessions(id);--> statement-breakpoint
ALTER TABLE `sessions` ADD `archived_at` text;