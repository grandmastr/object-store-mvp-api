ALTER TABLE "Item"
  ADD COLUMN "encryptionMode" TEXT,
  ADD COLUMN "encryptedDek" BYTEA,
  ADD COLUMN "dekIv" BYTEA,
  ADD COLUMN "dekTag" BYTEA,
  ADD COLUMN "fileIv" BYTEA,
  ADD COLUMN "fileTag" BYTEA,
  ADD COLUMN "encryptionAlgorithm" TEXT,
  ADD COLUMN "encryptionVersion" INTEGER,
  ADD COLUMN "kekVersion" INTEGER;
