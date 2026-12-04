import { Injectable, NotFoundException } from "@nestjs/common";
import { AuthConfig } from "../auth/auth.config";
import { DatabaseService } from "../database.service";
import type { Prisma } from "../generated/prisma/client";
import { InvalidDtoException } from "../http/problem-details";
import { readableProjects } from "../projects/project-policy";
import {
  directoryAfter,
  directoryCursor,
} from "../workspaces/directory-cursor";
import { TaskListQuery, TaskPage } from "./task-list.dto";

function searchTasks(q: string): Prisma.TaskWhereInput {
  const literal = q.replace(/[\\%_]/g, "\\$&");
  const title = { title: { contains: literal, mode: "insensitive" as const } };
  const key = /^(.+)-([1-9]\d*)$/.exec(q);
  if (!key || Number(key[2]) > 2147483647) return title;
  return {
    OR: [
      title,
      { project: { key: key[1].toUpperCase() }, number: Number(key[2]) },
    ],
  };
}

function normalizeBound(value?: string) {
  if (value === undefined) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new InvalidDtoException();
  return new Date(timestamp).toISOString();
}

@Injectable()
export class TaskListService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AuthConfig,
  ) {}
  async list(
    actorId: string,
    projectId: string,
    query: TaskListQuery,
  ): Promise<TaskPage> {
    const dueFrom = normalizeBound(query.dueFrom);
    const dueTo = normalizeBound(query.dueTo);
    if (dueFrom && dueTo && dueFrom > dueTo) throw new InvalidDtoException();
    const field = query.sort.startsWith("number_") ? "number" : "updatedAt";
    const direction = query.sort.endsWith("_desc") ? "desc" : "asc";
    const scope = [
      "task-list",
      actorId,
      projectId,
      query.sort,
      query.statusId ?? "",
      query.priority ?? "",
      query.assigneeId ?? "",
      dueFrom ?? "",
      dueTo ?? "",
      query.q ?? "",
    ];
    const filters: Prisma.TaskWhereInput[] = [];
    if (query.q) filters.push(searchTasks(query.q));
    if (query.cursor !== undefined) {
      // Only payloads signed for this actor, project, ordering and filter set reach JSON.parse.
      const [value, id] = JSON.parse(
        directoryAfter(this.config.secret, scope, query.cursor),
      ) as [string | number, string];
      const comparison = direction === "asc" ? "gt" : "lt";
      filters.push({
        OR: [
          { [field]: { [comparison]: value } },
          { [field]: value, id: { [comparison]: id } },
        ],
      });
    }
    const { key, rows } = await this.db.$transaction(
      async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: projectId, ...readableProjects(actorId) },
          select: { workspaceId: true, key: true },
        });
        if (!project) throw new NotFoundException();
        const rows = await tx.task.findMany({
          where: {
            workspaceId: project.workspaceId,
            projectId,
            archivedAt: null,
            deletedAt: null,
            statusId: query.statusId,
            priority: query.priority,
            assigneeId: query.assigneeId,
            dueDate:
              dueFrom || dueTo ? { gte: dueFrom, lte: dueTo } : undefined,
            AND: filters,
          },
          orderBy: [{ [field]: direction }, { id: direction }],
          take: query.limit + 1,
          select: {
            id: true,
            number: true,
            title: true,
            statusId: true,
            priority: true,
            assigneeId: true,
            dueDate: true,
            updatedAt: true,
            version: true,
          },
        });
        return { key: project.key, rows };
      },
      { isolationLevel: "RepeatableRead" },
    );
    const data = rows
      .slice(0, query.limit)
      .map((task) => ({ ...task, key: key + "-" + task.number }));
    const hasNextPage = rows.length > query.limit;
    const last = data[data.length - 1];
    const nextCursor = hasNextPage
      ? directoryCursor(
          this.config.secret,
          scope,
          JSON.stringify([last[field], last.id]),
        )
      : null;
    return { data, pageInfo: { hasNextPage, nextCursor } };
  }
}
