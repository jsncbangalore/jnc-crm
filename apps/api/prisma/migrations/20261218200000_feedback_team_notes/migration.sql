-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "teamNext" TEXT,
ADD COLUMN     "teamNextAt" TIMESTAMP(3),
ADD COLUMN     "teamNotesAt" TIMESTAMP(3),
ADD COLUMN     "teamNotesBy" TEXT,
ADD COLUMN     "teamSummary" TEXT,
ADD COLUMN     "solvedAt" TIMESTAMP(3);
