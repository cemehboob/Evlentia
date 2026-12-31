-- Add per-user display preferences JSON column to User
ALTER TABLE "User" ADD COLUMN "displayPreferences" JSONB;
