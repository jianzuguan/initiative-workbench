CREATE TABLE `prompt_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`text` text NOT NULL,
	`position` integer NOT NULL
);
--> statement-breakpoint
-- Starting templates, added once with the table; edit or remove them in the app.
INSERT INTO `prompt_templates` (`id`, `label`, `text`, `position`) VALUES
	('tpl-wrap-up', 'Wrap up', 'Wrap up: make sure everything is committed and the tests pass, then summarise what changed, what is left, and anything I should check myself.', 1),
	('tpl-review', 'Review', 'Review what you have done so far for bugs, missed cases and anything that breaks the project''s rules, then fix what you find.', 2),
	('tpl-tests', 'Add tests', 'Add tests for what you just changed, run them, and fix any failures. Don''t skip or weaken a test to get green.', 3),
	('tpl-explain', 'Explain', 'Explain briefly, in plain language, what you did and why, and what I should know before I build on it.', 4),
	('tpl-pr', 'Open PR', 'Open a pull request for this work, following the repository''s PR conventions, and give me the link.', 5);
