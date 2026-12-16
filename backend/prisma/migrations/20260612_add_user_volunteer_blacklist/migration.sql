-- CreateTable
CREATE TABLE `user_volunteer_blacklist` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `province` VARCHAR(20) NOT NULL,
    `subjectType` VARCHAR(20) NOT NULL,
    `applicationLevel` VARCHAR(20) NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `majorName` VARCHAR(100) NULL,
    `majorGroup` VARCHAR(50) NULL,
    `groupName` VARCHAR(100) NULL,
    `majorGroupMajors` JSON NULL,
    `optionKey` VARCHAR(500) NOT NULL,
    `reason` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `user_volunteer_blacklist_userId_optionKey_key`(`userId`, `optionKey`),
    INDEX `user_volunteer_blacklist_userId_idx`(`userId`),
    INDEX `user_volunteer_blacklist_optionKey_idx`(`optionKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_volunteer_blacklist`
ADD CONSTRAINT `user_volunteer_blacklist_userId_fkey`
FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
