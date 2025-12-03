-- Add EDIT permission to SharePermission enum to match Prisma schema
ALTER TYPE "SharePermission" ADD VALUE IF NOT EXISTS 'EDIT';
