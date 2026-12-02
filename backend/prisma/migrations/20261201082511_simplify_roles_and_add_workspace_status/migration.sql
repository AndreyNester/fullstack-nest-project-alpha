BEGIN;

-- CreateEnum
CREATE TYPE "WorkspaceStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- AlterEnum
CREATE TYPE "WorkspaceRole_new" AS ENUM ('OWNER', 'MEMBER', 'VIEWER');
ALTER TABLE "WorkspaceMember"
    ALTER COLUMN "role" TYPE "WorkspaceRole_new"
    USING (CASE WHEN "role" = 'ADMIN' THEN 'MEMBER' ELSE "role"::text END)::"WorkspaceRole_new";
ALTER TYPE "WorkspaceRole" RENAME TO "WorkspaceRole_old";
ALTER TYPE "WorkspaceRole_new" RENAME TO "WorkspaceRole";
DROP TYPE "WorkspaceRole_old";

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN "status" "WorkspaceStatus" NOT NULL DEFAULT 'ACTIVE';

COMMIT;
