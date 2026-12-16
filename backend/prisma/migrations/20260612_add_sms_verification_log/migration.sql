-- CreateTable
CREATE TABLE `sms_verification_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `phoneHash` VARCHAR(64) NOT NULL,
    `ipHash` VARCHAR(64) NOT NULL,
    `phoneMasked` VARCHAR(20) NOT NULL,
    `scene` VARCHAR(30) NOT NULL,
    `action` VARCHAR(20) NOT NULL,
    `status` VARCHAR(30) NOT NULL,
    `blockedReason` VARCHAR(100) NULL,
    `providerCode` VARCHAR(100) NULL,
    `providerRequestId` VARCHAR(100) NULL,
    `bizId` VARCHAR(100) NULL,
    `outId` VARCHAR(100) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sms_verification_logs_phoneHash_action_createdAt_idx`(`phoneHash`, `action`, `createdAt`),
    INDEX `sms_verification_logs_ipHash_action_createdAt_idx`(`ipHash`, `action`, `createdAt`),
    INDEX `sms_verification_logs_scene_phoneHash_action_createdAt_idx`(`scene`, `phoneHash`, `action`, `createdAt`),
    INDEX `sms_verification_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
