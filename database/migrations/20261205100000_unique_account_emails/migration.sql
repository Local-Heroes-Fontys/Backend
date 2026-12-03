-- One email, one account: an email can no longer belong to a parent and a club representative (or
-- any two accounts). The email is the primary key of account_emails, so the database refuses a
-- duplicate, also for two requests at the same moment. It makes one login form possible: the email
-- alone says which account logs in.
--
-- Each row points to exactly one account. That rule lives in the repositories: MySQL doesn't allow
-- a CHECK constraint on columns with an ON DELETE CASCADE foreign key, and the cascade matters more
-- here (deleting an account frees its email).

-- CreateTable
CREATE TABLE `account_emails` (
    `email` VARCHAR(254) NOT NULL,
    `parentId` INTEGER NULL,
    `clubRepresentativeId` INTEGER NULL,
    `administratorId` INTEGER NULL,

    UNIQUE INDEX `account_emails_parentId_key`(`parentId`),
    UNIQUE INDEX `account_emails_clubRepresentativeId_key`(`clubRepresentativeId`),
    UNIQUE INDEX `account_emails_administratorId_key`(`administratorId`),
    PRIMARY KEY (`email`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `account_emails` ADD CONSTRAINT `account_emails_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `parents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_emails` ADD CONSTRAINT `account_emails_clubRepresentativeId_fkey` FOREIGN KEY (`clubRepresentativeId`) REFERENCES `club_representatives`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_emails` ADD CONSTRAINT `account_emails_administratorId_fkey` FOREIGN KEY (`administratorId`) REFERENCES `administrators`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Register the existing accounts. If an email is already used by two accounts, this fails with
-- "Duplicate entry '<email>' for key 'account_emails.PRIMARY'": give one of the two accounts
-- another email (or delete it), then run the migration again. The migration doesn't guess which
-- account should keep the email.
INSERT INTO `account_emails` (`email`, `administratorId`) SELECT `email`, `id` FROM `administrators`;
INSERT INTO `account_emails` (`email`, `clubRepresentativeId`) SELECT `email`, `id` FROM `club_representatives`;
INSERT INTO `account_emails` (`email`, `parentId`) SELECT `email`, `id` FROM `parents`;
