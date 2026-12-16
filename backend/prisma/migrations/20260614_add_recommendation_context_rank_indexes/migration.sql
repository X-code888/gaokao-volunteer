-- MySQL 5.7 compatible: add lookup indexes for normalized batch/gender recommendation scans.

SET @idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'recommendation_rank_index'
    AND INDEX_NAME = 'recommendation_rank_context_rank_idx'
);
SET @sql := IF(@idx_exists = 0,
  'CREATE INDEX `recommendation_rank_context_rank_idx` ON `recommendation_rank_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `avgRank`, `genderRequirement`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @idx_exists := (
  SELECT COUNT(1) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'recommendation_major_group_index'
    AND INDEX_NAME = 'recommendation_mg_context_rank_idx'
);
SET @sql := IF(@idx_exists = 0,
  'CREATE INDEX `recommendation_mg_context_rank_idx` ON `recommendation_major_group_index`(`province`, `admissionCategory`, `subjectType`, `applicationLevel`, `batchCategory`, `avgRank`, `genderRequirement`)',
  'SELECT 1'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
