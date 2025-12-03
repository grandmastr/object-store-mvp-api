ALTER TABLE "Item" ADD COLUMN "contentHash" TEXT;
CREATE INDEX "Item_orgId_parentId_contentHash_idx" ON "Item"("orgId", "parentId", "contentHash") WHERE "contentHash" IS NOT NULL;
