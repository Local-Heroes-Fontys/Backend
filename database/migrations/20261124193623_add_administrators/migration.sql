-- Partly written by hand: existing activities become APPROVED (see below) and a CHECK is added.

-- CreateTable
CREATE TABLE `administrators` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `administrators_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Activities that existed before reviewing was added stay visible, so they count as approved, like
-- the clubs in *_complete_clubs_and_representatives. New activities start as PENDING (the default
-- is changed right below). Their reviewer stays NULL: nobody actually reviewed them.
ALTER TABLE `activities`
    ADD COLUMN `approvalStatus` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'APPROVED',
    ADD COLUMN `reviewedAt` DATETIME(3) NULL,
    ADD COLUMN `reviewedById` INTEGER NULL;

ALTER TABLE `activities` ALTER COLUMN `approvalStatus` SET DEFAULT 'PENDING';

ALTER TABLE `sports_clubs`
    ADD COLUMN `reviewedAt` DATETIME(3) NULL,
    ADD COLUMN `reviewedById` INTEGER NULL;

-- Something that is still PENDING has never been reviewed. (`reviewedById` can't be part of this
-- CHECK: MySQL forbids CHECKs on a column with ON DELETE SET NULL.)
ALTER TABLE `sports_clubs`
    ADD CONSTRAINT `sports_clubs_pending_not_reviewed`
        CHECK (`approvalStatus` <> 'PENDING' OR `reviewedAt` IS NULL);

ALTER TABLE `activities`
    ADD CONSTRAINT `activities_pending_not_reviewed`
        CHECK (`approvalStatus` <> 'PENDING' OR `reviewedAt` IS NULL);

-- CreateIndex
CREATE INDEX `activities_approvalStatus_idx` ON `activities`(`approvalStatus`);

-- CreateIndex
CREATE INDEX `sports_clubs_approvalStatus_idx` ON `sports_clubs`(`approvalStatus`);

-- AddForeignKey
ALTER TABLE `sports_clubs` ADD CONSTRAINT `sports_clubs_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `administrators`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `activities` ADD CONSTRAINT `activities_reviewedById_fkey` FOREIGN KEY (`reviewedById`) REFERENCES `administrators`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
