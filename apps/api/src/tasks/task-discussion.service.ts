import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuthConfig } from "../auth/auth.config";
import { DatabaseService } from "../database.service";
import type { Prisma } from "../generated/prisma/client";
import {
  authorizeProjectWrite,
  readableProjects,
} from "../projects/project-policy";
import {
  directoryAfter,
  directoryCursor,
} from "../workspaces/directory-cursor";
import { DiscussionQuery } from "./task-discussion.dto";

const commentSelect = {
  id: true,
  taskId: true,
  authorId: true,
  content: true,
  createdAt: true,
  editedAt: true,
} as const;
type Tx = Prisma.TransactionClient;
async function visibleTask(tx: Tx, actorId: string, id: string) {
  const task = await tx.task.findFirst({
    where: { id, deletedAt: null, project: readableProjects(actorId) },
    select: { id: true, workspaceId: true, projectId: true, archivedAt: true },
  });
  if (!task) throw new NotFoundException();
  return task;
}
async function writableTask(tx: Tx, actorId: string, taskId: string) {
  const scope = await visibleTask(tx, actorId, taskId);
  await authorizeProjectWrite(tx, actorId, scope.projectId, "writeTask");
  // Recheck task state under the same workspace lock used by task and membership writes.
  const task = await visibleTask(tx, actorId, taskId);
  if (task.archivedAt) throw new ConflictException();
  return { workspaceId: task.workspaceId, taskId: task.id };
}
function afterCursor(secret: string, scope: string[], cursor?: string) {
  if (cursor === undefined) return undefined;
  const [createdAt, id] = JSON.parse(directoryAfter(secret, scope, cursor)) as [
    string,
    string,
  ];
  return [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: id } }];
}

@Injectable()
export class TaskDiscussionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AuthConfig,
  ) {}
  async page(
    actorId: string,
    taskId: string,
    kind: "comments" | "activities",
    query: DiscussionQuery,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const { workspaceId } = await visibleTask(tx, actorId, taskId);
        const scope = ["task-discussion", kind, actorId, workspaceId, taskId];
        const where = {
          workspaceId,
          taskId,
          OR: afterCursor(this.config.secret, scope, query.cursor),
        };
        const options = {
          orderBy: [
            { createdAt: "asc" },
            { id: "asc" },
          ] satisfies Prisma.TaskActivityOrderByWithRelationInput[],
          take: query.limit + 1,
        };
        const rows =
          kind === "comments"
            ? await tx.taskComment.findMany({
                ...options,
                where: { ...where, deletedAt: null },
                select: commentSelect,
              })
            : await tx.taskActivity.findMany({
                ...options,
                where,
                select: {
                  id: true,
                  taskId: true,
                  actorId: true,
                  action: true,
                  change: true,
                  createdAt: true,
                },
              });
        const data = rows.slice(0, query.limit);
        const hasNextPage = rows.length > query.limit;
        const last = data[data.length - 1];
        return {
          data,
          pageInfo: {
            hasNextPage,
            nextCursor: hasNextPage
              ? directoryCursor(
                  this.config.secret,
                  scope,
                  JSON.stringify([last.createdAt, last.id]),
                )
              : null,
          },
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async create(actorId: string, taskId: string, content: string) {
    return this.db.$transaction(async (tx) => {
      const scope = await writableTask(tx, actorId, taskId);
      const comment = await tx.taskComment.create({
        data: { ...scope, authorId: actorId, content },
        select: commentSelect,
      });
      await tx.taskActivity.create({
        data: {
          ...scope,
          actorId,
          action: "COMMENT_CREATED",
          change: { commentId: comment.id },
        },
      });
      return comment;
    });
  }
  async change(
    actorId: string,
    id: string,
    content: string | null,
    requestId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.taskComment.findFirst({
        where: {
          id,
          deletedAt: null,
          task: { deletedAt: null, project: readableProjects(actorId) },
        },
        select: { taskId: true },
      });
      if (!existing) throw new NotFoundException();
      const scope = await writableTask(tx, actorId, existing.taskId);
      const where = { ...scope, id, deletedAt: null };
      const comment = await tx.taskComment.findFirst({
        where,
        select: { authorId: true },
      });
      if (!comment) throw new NotFoundException();
      if (comment.authorId !== actorId) throw new ForbiddenException();
      const deleting = content === null;
      const action = deleting ? "COMMENT_DELETED" : "COMMENT_EDITED";
      const updated = await tx.taskComment.update({
        where: { ...where, authorId: actorId },
        data:
          content === null
            ? { deletedAt: new Date() }
            : { content, editedAt: new Date() },
        select: commentSelect,
      });
      await tx.taskActivity.create({
        data: { ...scope, actorId, action, change: { commentId: id } },
      });
      await tx.auditLog.create({
        data: {
          workspaceId: scope.workspaceId,
          actorId,
          action,
          targetType: "TaskComment",
          targetId: id,
          requestId,
          details: { taskId: scope.taskId },
        },
      });
      return updated;
    });
  }
}
