CREATE TABLE "task_comments" (
    "id" TEXT PRIMARY KEY,
    "workspaceId" TEXT NOT NULL CONSTRAINT "task_comments_workspaceId_fkey" REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "taskId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL CONSTRAINT "task_comments_authorId_fkey" REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "content" TEXT NOT NULL CHECK (length("content") BETWEEN 1 AND 10000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "task_comments_workspaceId_taskId_fkey" FOREIGN KEY ("workspaceId", "taskId") REFERENCES "tasks"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "task_comments_taskId_createdAt_id_idx" ON "task_comments" ("taskId", "createdAt", "id");
