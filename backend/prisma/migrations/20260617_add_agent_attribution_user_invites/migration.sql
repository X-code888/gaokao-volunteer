ALTER TABLE users
  ADD COLUMN inviteCode VARCHAR(20) NULL,
  ADD COLUMN invitedByUserId INT NULL,
  ADD COLUMN invitedAt DATETIME NULL,
  ADD COLUMN termsAcceptedAt DATETIME NULL,
  ADD COLUMN termsVersion VARCHAR(30) NULL,
  ADD COLUMN termsAcceptedIpHash VARCHAR(80) NULL,
  ADD COLUMN termsAcceptedUserAgent VARCHAR(300) NULL;

CREATE UNIQUE INDEX users_inviteCode_key ON users(inviteCode);
CREATE INDEX users_invitedByUserId_idx ON users(invitedByUserId);

CREATE TABLE IF NOT EXISTS user_agent_attributions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  userId INT NOT NULL,
  agentId INT NOT NULL,
  agentCode VARCHAR(20) NOT NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'agent_link',
  status VARCHAR(30) NOT NULL DEFAULT 'active',
  firstSeenAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lastSeenAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY user_agent_attributions_userId_key (userId),
  KEY user_agent_attributions_agentId_status_idx (agentId, status),
  KEY user_agent_attributions_agentCode_idx (agentCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_invite_rebate_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  publicId VARCHAR(40) NOT NULL UNIQUE,
  orderId INT NOT NULL,
  inviterUserId INT NOT NULL,
  inviteeUserId INT NOT NULL,
  amountCents INT NOT NULL,
  percentBps INT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending_review',
  snapshot JSON NULL,
  reviewedByAdminId INT NULL,
  reviewNote VARCHAR(300) NULL,
  paidAt DATETIME NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY user_invite_rebate_records_orderId_key (orderId),
  KEY user_invite_rebate_records_inviter_status_idx (inviterUserId, status),
  KEY user_invite_rebate_records_invitee_idx (inviteeUserId),
  KEY user_invite_rebate_records_status_idx (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
