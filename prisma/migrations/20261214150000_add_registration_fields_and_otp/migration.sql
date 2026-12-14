
ALTER TABLE `users`
    ADD COLUMN `date_of_birth` DATE NULL,
    ADD COLUMN `gender` VARCHAR(20) NULL,
    ADD COLUMN `privacy_accepted_at` DATETIME(3) NULL,
    ADD COLUMN `terms_accepted_at` DATETIME(3) NULL;

CREATE TABLE `email_verification_otps` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `code_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_sent_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `email_verification_otps_user_id_key` (`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `email_verification_otps`
    ADD CONSTRAINT `email_verification_otps_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;
