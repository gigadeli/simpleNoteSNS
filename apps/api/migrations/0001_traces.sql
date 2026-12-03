CREATE TABLE `ban_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`source_user_id` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	FOREIGN KEY (`source_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_ban_signals_source` ON `ban_signals` (`source_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_ban_signals` ON `ban_signals` (`kind`,`value`,`source_user_id`);--> statement-breakpoint
CREATE TABLE `user_traces` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`trace_key` text NOT NULL,
	`ip_hash` text NOT NULL,
	`ip_net_hash` text NOT NULL,
	`ip_masked` text NOT NULL,
	`country` text,
	`asn` integer,
	`as_org` text,
	`user_agent` text NOT NULL,
	`accept_language` text,
	`device_id` text,
	`fp_hash` text,
	`client` text,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`hits` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_user_traces_ip` ON `user_traces` (`ip_hash`);--> statement-breakpoint
CREATE INDEX `idx_user_traces_net` ON `user_traces` (`ip_net_hash`);--> statement-breakpoint
CREATE INDEX `idx_user_traces_device` ON `user_traces` (`device_id`);--> statement-breakpoint
CREATE INDEX `idx_user_traces_fp` ON `user_traces` (`fp_hash`);--> statement-breakpoint
CREATE INDEX `idx_user_traces_last_seen` ON `user_traces` (`last_seen_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_user_traces_key` ON `user_traces` (`user_id`,`trace_key`);--> statement-breakpoint
ALTER TABLE `users` ADD `flag_reason` text;