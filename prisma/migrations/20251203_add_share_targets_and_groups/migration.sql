-- Add share target type
CREATE TYPE "ShareTargetType" AS ENUM ('LINK', 'USER', 'GROUP');

-- Extend ShareLink with target info
ALTER TABLE "ShareLink"
  ADD COLUMN "targetType" "ShareTargetType" NOT NULL DEFAULT 'LINK',
  ADD COLUMN "targetEmail" TEXT,
  ADD COLUMN "targetGroupId" TEXT;

-- Indexes for targeted shares
CREATE INDEX "ShareLink_orgId_itemId_targetType_targetEmail_idx"
  ON "ShareLink"("orgId", "itemId", "targetType", "targetEmail");
CREATE INDEX "ShareLink_orgId_itemId_targetType_targetGroupId_idx"
  ON "ShareLink"("orgId", "itemId", "targetType", "targetGroupId");

-- Groups
CREATE TABLE "Group" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Group_orgId_name_key" ON "Group"("orgId", "name");

-- Group members
CREATE TABLE "GroupMember" (
  "groupId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupMember_pkey" PRIMARY KEY ("groupId", "userId")
);
CREATE INDEX "GroupMember_userId_idx" ON "GroupMember"("userId");

-- FKs
ALTER TABLE "Group"
  ADD CONSTRAINT "Group_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GroupMember"
  ADD CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "GroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ShareLink"
  ADD CONSTRAINT "ShareLink_targetGroupId_fkey" FOREIGN KEY ("targetGroupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;


