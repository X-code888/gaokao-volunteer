-- CreateTable
CREATE TABLE `provinces` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(10) NOT NULL,
    `name` VARCHAR(20) NOT NULL,
    `shortName` VARCHAR(10) NULL,
    `examMode` VARCHAR(50) NULL,
    `subjectSetup` VARCHAR(100) NULL,
    `subjectTypes` JSON NULL,
    `examRequirements` VARCHAR(200) NULL,
    `volunteerMode` VARCHAR(50) NULL,
    `needAdjustment` BOOLEAN NULL DEFAULT false,
    `undergraduateVolunteers` INTEGER NULL,
    `juniorCollegeVolunteers` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `provinces_code_key`(`code`),
    INDEX `provinces_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `colleges` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `shortName` VARCHAR(50) NULL,
    `provinceId` INTEGER NULL,
    `province` VARCHAR(20) NULL,
    `city` VARCHAR(50) NULL,
    `address` VARCHAR(200) NULL,
    `latitude` DECIMAL(10, 6) NULL,
    `longitude` DECIMAL(10, 6) NULL,
    `type` VARCHAR(50) NULL,
    `nature` VARCHAR(20) NULL,
    `level` VARCHAR(50) NULL,
    `is985` BOOLEAN NOT NULL DEFAULT false,
    `is211` BOOLEAN NOT NULL DEFAULT false,
    `isDoubleFirstClass` BOOLEAN NOT NULL DEFAULT false,
    `features` JSON NULL,
    `website` VARCHAR(200) NULL,
    `phone` VARCHAR(50) NULL,
    `description` TEXT NULL,
    `employmentRate` DECIMAL(5, 2) NULL,
    `postgradRate` DECIMAL(5, 2) NULL,
    `satisfaction` INTEGER NULL,
    `ranking` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `colleges_code_key`(`code`),
    INDEX `colleges_name_idx`(`name`),
    INDEX `colleges_province_idx`(`province`),
    INDEX `colleges_level_idx`(`level`),
    INDEX `colleges_is985_is211_isDoubleFirstClass_idx`(`is985`, `is211`, `isDoubleFirstClass`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `majors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `categoryCode` VARCHAR(20) NULL,
    `category` VARCHAR(50) NULL,
    `doorCode` VARCHAR(10) NULL,
    `door` VARCHAR(30) NULL,
    `degree` VARCHAR(50) NULL,
    `duration` INTEGER NULL DEFAULT 4,
    `isSpecial` BOOLEAN NOT NULL DEFAULT false,
    `isNationalKey` BOOLEAN NOT NULL DEFAULT false,
    `description` TEXT NULL,
    `trainingGoal` TEXT NULL,
    `mainCourses` JSON NULL,
    `careerDirection` JSON NULL,
    `averageSalary` INTEGER NULL,
    `salaryMin` INTEGER NULL,
    `salaryMax` INTEGER NULL,
    `employmentRate` DECIMAL(5, 2) NULL,
    `satisfaction` INTEGER NULL,
    `relatedMajors` JSON NULL,
    `selectedSubjects` JSON NULL,
    `specialSchools` JSON NULL,
    `features` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `majors_code_key`(`code`),
    INDEX `majors_name_idx`(`name`),
    INDEX `majors_category_idx`(`category`),
    INDEX `majors_door_idx`(`door`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `college_majors` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `collegeId` INTEGER NOT NULL,
    `majorId` INTEGER NOT NULL,
    `isSpecial` BOOLEAN NOT NULL DEFAULT false,
    `isNationalKey` BOOLEAN NOT NULL DEFAULT false,
    `ranking` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `college_majors_collegeId_idx`(`collegeId`),
    INDEX `college_majors_majorId_idx`(`majorId`),
    UNIQUE INDEX `college_majors_collegeId_majorId_key`(`collegeId`, `majorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `major_admission_scores` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `collegeId` INTEGER NOT NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `majorId` INTEGER NULL,
    `majorName` VARCHAR(100) NOT NULL,
    `year` YEAR NOT NULL,
    `provinceId` INTEGER NULL,
    `province` VARCHAR(20) NOT NULL,
    `batch` VARCHAR(50) NULL,
    `subjectType` VARCHAR(20) NULL,
    `majorGroup` VARCHAR(50) NULL,
    `minScore` INTEGER NULL,
    `minRank` INTEGER NULL,
    `avgScore` DECIMAL(6, 1) NULL,
    `maxScore` INTEGER NULL,
    `planCount` INTEGER NULL,
    `enrolledCount` INTEGER NULL,
    `remark` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `major_admission_scores_collegeId_year_province_idx`(`collegeId`, `year`, `province`),
    INDEX `major_admission_scores_majorId_year_province_idx`(`majorId`, `year`, `province`),
    INDEX `major_admission_scores_province_year_minRank_idx`(`province`, `year`, `minRank`),
    INDEX `major_admission_scores_year_province_subjectType_idx`(`year`, `province`, `subjectType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `college_admission_scores` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `collegeId` INTEGER NOT NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `year` YEAR NOT NULL,
    `provinceId` INTEGER NULL,
    `province` VARCHAR(20) NOT NULL,
    `batch` VARCHAR(50) NULL,
    `subjectType` VARCHAR(20) NULL,
    `minScore` INTEGER NULL,
    `minRank` INTEGER NULL,
    `avgScore` DECIMAL(6, 1) NULL,
    `maxScore` INTEGER NULL,
    `planCount` INTEGER NULL,
    `enrolledCount` INTEGER NULL,
    `chineseScore` INTEGER NULL,
    `mathScore` INTEGER NULL,
    `englishScore` INTEGER NULL,
    `comprehensiveScore` INTEGER NULL,
    `remark` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `college_admission_scores_collegeId_year_province_idx`(`collegeId`, `year`, `province`),
    INDEX `college_admission_scores_province_year_minRank_idx`(`province`, `year`, `minRank`),
    INDEX `college_admission_scores_year_province_subjectType_batch_idx`(`year`, `province`, `subjectType`, `batch`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `score_rank` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `provinceId` INTEGER NULL,
    `province` VARCHAR(20) NOT NULL,
    `year` YEAR NOT NULL,
    `subjectType` VARCHAR(20) NULL,
    `score` INTEGER NOT NULL,
    `sameScoreCount` INTEGER NULL,
    `totalRank` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `score_rank_province_year_subjectType_score_idx`(`province`, `year`, `subjectType`, `score`),
    INDEX `score_rank_province_year_subjectType_totalRank_idx`(`province`, `year`, `subjectType`, `totalRank`),
    UNIQUE INDEX `score_rank_province_year_subjectType_score_key`(`province`, `year`, `subjectType`, `score`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `discipline_evaluations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `collegeId` INTEGER NOT NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `majorId` INTEGER NULL,
    `discipline` VARCHAR(100) NOT NULL,
    `majorCategory` VARCHAR(50) NULL,
    `majorGroup` VARCHAR(50) NULL,
    `round4Grade` VARCHAR(10) NULL,
    `round4Info` VARCHAR(100) NULL,
    `round5Grade` VARCHAR(10) NULL,
    `round5Name` VARCHAR(100) NULL,
    `round5Description` VARCHAR(200) NULL,
    `province` VARCHAR(20) NULL,
    `city` VARCHAR(50) NULL,
    `tags` VARCHAR(100) NULL,
    `firstClassUniversity` VARCHAR(50) NULL,
    `nature` VARCHAR(20) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `discipline_evaluations_collegeId_idx`(`collegeId`),
    INDEX `discipline_evaluations_discipline_idx`(`discipline`),
    INDEX `discipline_evaluations_round4Grade_idx`(`round4Grade`),
    INDEX `discipline_evaluations_round5Grade_idx`(`round5Grade`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zhangxuefeng_quotes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `quoteType` VARCHAR(20) NOT NULL,
    `collegeId` INTEGER NULL,
    `collegeName` VARCHAR(100) NULL,
    `majorId` INTEGER NULL,
    `majorCode` VARCHAR(20) NULL,
    `quote` TEXT NOT NULL,
    `evaluation` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `zhangxuefeng_quotes_quoteType_idx`(`quoteType`),
    INDEX `zhangxuefeng_quotes_collegeId_idx`(`collegeId`),
    INDEX `zhangxuefeng_quotes_majorId_idx`(`majorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `province_policies` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `provinceId` INTEGER NOT NULL,
    `province` VARCHAR(20) NOT NULL,
    `year` YEAR NOT NULL,
    `examMode` VARCHAR(50) NOT NULL,
    `modeDescription` VARCHAR(200) NULL,
    `subjectSetup` VARCHAR(100) NULL,
    `subjectTypes` JSON NULL,
    `examRequirements` VARCHAR(200) NULL,
    `volunteerMode` VARCHAR(50) NOT NULL,
    `needAdjustment` BOOLEAN NOT NULL DEFAULT false,
    `undergraduateVolunteers` INTEGER NULL,
    `undergraduateDetail` JSON NULL,
    `juniorCollegeVolunteers` INTEGER NULL,
    `juniorCollegeDetail` JSON NULL,
    `specialPolicies` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `province_policies_province_year_idx`(`province`, `year`),
    UNIQUE INDEX `province_policies_provinceId_year_key`(`provinceId`, `year`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `colleges` ADD CONSTRAINT `colleges_provinceId_fkey` FOREIGN KEY (`provinceId`) REFERENCES `provinces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `college_majors` ADD CONSTRAINT `college_majors_collegeId_fkey` FOREIGN KEY (`collegeId`) REFERENCES `colleges`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `college_majors` ADD CONSTRAINT `college_majors_majorId_fkey` FOREIGN KEY (`majorId`) REFERENCES `majors`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `major_admission_scores` ADD CONSTRAINT `major_admission_scores_collegeId_fkey` FOREIGN KEY (`collegeId`) REFERENCES `colleges`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `major_admission_scores` ADD CONSTRAINT `major_admission_scores_majorId_fkey` FOREIGN KEY (`majorId`) REFERENCES `majors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `major_admission_scores` ADD CONSTRAINT `major_admission_scores_provinceId_fkey` FOREIGN KEY (`provinceId`) REFERENCES `provinces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `college_admission_scores` ADD CONSTRAINT `college_admission_scores_collegeId_fkey` FOREIGN KEY (`collegeId`) REFERENCES `colleges`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `college_admission_scores` ADD CONSTRAINT `college_admission_scores_provinceId_fkey` FOREIGN KEY (`provinceId`) REFERENCES `provinces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `score_rank` ADD CONSTRAINT `score_rank_provinceId_fkey` FOREIGN KEY (`provinceId`) REFERENCES `provinces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discipline_evaluations` ADD CONSTRAINT `discipline_evaluations_collegeId_fkey` FOREIGN KEY (`collegeId`) REFERENCES `colleges`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `discipline_evaluations` ADD CONSTRAINT `discipline_evaluations_majorId_fkey` FOREIGN KEY (`majorId`) REFERENCES `majors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zhangxuefeng_quotes` ADD CONSTRAINT `zhangxuefeng_quotes_collegeId_fkey` FOREIGN KEY (`collegeId`) REFERENCES `colleges`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zhangxuefeng_quotes` ADD CONSTRAINT `zhangxuefeng_quotes_majorId_fkey` FOREIGN KEY (`majorId`) REFERENCES `majors`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `province_policies` ADD CONSTRAINT `province_policies_provinceId_fkey` FOREIGN KEY (`provinceId`) REFERENCES `provinces`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

