CREATE TABLE `ideas` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`raw_transcript` text,
	`source` text NOT NULL,
	`state` text DEFAULT 'new' NOT NULL,
	`picked_up_by_session_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`reviewed_at` text,
	FOREIGN KEY (`picked_up_by_session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
