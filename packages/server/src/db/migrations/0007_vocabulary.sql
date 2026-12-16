CREATE TABLE `vocabulary_terms` (
	`id` text PRIMARY KEY NOT NULL,
	`term` text NOT NULL,
	`hint` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vocabulary_terms_term_unique` ON `vocabulary_terms` (`term`);