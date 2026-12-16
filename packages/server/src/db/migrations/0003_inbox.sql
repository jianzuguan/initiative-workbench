CREATE TABLE `inbox_items` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`event_seq` integer,
	`type` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`summary` text NOT NULL,
	`payload_json` text NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`snoozed_until` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`resolved_at` text,
	`resolution` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_items_dedupe` ON `inbox_items` (`dedupe_key`);