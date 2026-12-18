ALTER TABLE `sessions` ADD `view` text DEFAULT 'chat' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `terminal_mark` text;