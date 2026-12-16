-- CreateIndex
SET @recommend_lookup_index_exists := (
    SELECT COUNT(1)
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'major_admission_scores'
      AND INDEX_NAME = 'major_admission_scores_recommend_lookup_idx'
);
SET @recommend_lookup_index_sql := IF(
    @recommend_lookup_index_exists = 0,
    'CREATE INDEX `major_admission_scores_recommend_lookup_idx` ON `major_admission_scores`(`province`, `subjectType`, `year`, `minRank`)',
    'SELECT 1'
);
PREPARE recommend_lookup_index_stmt FROM @recommend_lookup_index_sql;
EXECUTE recommend_lookup_index_stmt;
DEALLOCATE PREPARE recommend_lookup_index_stmt;

-- CreateTable
CREATE TABLE IF NOT EXISTS `recommendation_rank_index` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `optionHash` CHAR(64) NOT NULL,
    `province` VARCHAR(20) NOT NULL,
    `subjectType` VARCHAR(20) NOT NULL,
    `applicationLevel` VARCHAR(20) NOT NULL,
    `collegeId` INTEGER NULL,
    `collegeName` VARCHAR(100) NOT NULL,
    `majorId` INTEGER NULL,
    `majorName` VARCHAR(100) NOT NULL,
    `avgRank` INTEGER NOT NULL,
    `avgScore` INTEGER NULL,
    `strictestRank` INTEGER NULL,
    `yearData` LONGTEXT NULL,
    `yearCount` INTEGER NOT NULL,
    `latestYear` SMALLINT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recommendation_rank_index_optionHash_key`(`optionHash`),
    INDEX `recommendation_rank_lookup_idx`(`province`, `subjectType`, `applicationLevel`, `avgRank`),
    INDEX `recommendation_rank_latest_year_idx`(`province`, `subjectType`, `applicationLevel`, `latestYear`),
    INDEX `recommendation_rank_index_collegeId_idx`(`collegeId`),
    INDEX `recommendation_rank_index_majorId_idx`(`majorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `recommendation_rank_index_coverage` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `province` VARCHAR(20) NOT NULL,
    `subjectType` VARCHAR(20) NOT NULL,
    `applicationLevel` VARCHAR(20) NOT NULL,
    `sourceRows` INTEGER NOT NULL DEFAULT 0,
    `indexedRows` INTEGER NOT NULL DEFAULT 0,
    `rebuiltAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recommendation_rank_coverage_track_key`(`province`, `subjectType`, `applicationLevel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
