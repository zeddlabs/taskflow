import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma, Task } from "../generated/prisma/client";
import { DatabaseService } from "../database.service";
import {
  InvalidDtoException,
  TaskVersionConflict,
} from "../http/problem-details";
import {
  authorizeProjectWrite,
  readableProjects,
} from "../projects/project-policy";
import { allocateTaskNumber } from "./task-number";
import { CreateTaskDto, UpdateTaskDto, TaskDetail } from "./tasks.dto";
function detail(task: Task, key: string): TaskDetail {
  return { ...task, key, sortKey: task.sortKey.toFixed(15) };
}
function versionHeader(header: string | undefined) {
  if (header === undefined)
    throw new HttpException("Precondition Required", 428);
  const match = /^"([1-9]\d*)"$/.exec(header);
  if (!match) throw new InvalidDtoException();
  const version = Number(match[1]);
  if (version > 2147483647) throw new TaskVersionConflict();
  return version;
}
async function requireAssignee(
  tx: Prisma.TransactionClient,
  projectId: string,
  workspaceId: string,
  userId: string | undefined,
) {
  if (
    userId &&
    !(await tx.project.findFirst({
      where: { id: projectId, workspaceId, ...readableProjects(userId) },
      select: { id: true },
    }))
  )
    throw new InvalidDtoException();
}
@Injectable()
export class TasksService {
  constructor(private readonly db: DatabaseService) {}
  async create(actorId: string, projectId: string, dto: CreateTaskDto) {
    const startDate = dto.startDate ? new Date(dto.startDate) : null;
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (startDate && dueDate && dueDate < startDate)
      throw new InvalidDtoException();
    return this.db.$transaction(async (tx) => {
      const project = await authorizeProjectWrite(
        tx,
        actorId,
        projectId,
        "writeTask",
      );
      const { workspaceId } = project;
      const status = await tx.projectStatus.findFirst({
        where: {
          projectId,
          ...(dto.statusId ? { id: dto.statusId } : { category: "BACKLOG" }),
        },
        orderBy: { sortOrder: "asc" },
        select: { id: true, category: true },
      });
      if (!status) throw new InvalidDtoException();
      await requireAssignee(tx, projectId, workspaceId, dto.assigneeId);
      const { number, key } = await allocateTaskNumber(
        tx,
        workspaceId,
        projectId,
      );
      const task = await tx.task.create({
        data: {
          workspaceId,
          projectId,
          statusId: status.id,
          number,
          title: dto.title,
          description: dto.description,
          priority: dto.priority,
          reporterId: actorId,
          assigneeId: dto.assigneeId,
          startDate,
          dueDate,
          sortKey: number * 1024,
          completedAt: status.category === "DONE" ? new Date() : null,
        },
      });
      await tx.taskActivity.create({
        data: {
          workspaceId,
          taskId: task.id,
          actorId,
          action: "CREATED",
          change: {},
        },
      });
      return detail(task, key);
    });
  }
  async mutate(
    actorId: string,
    id: string,
    header: string | undefined,
    dto: UpdateTaskDto | null,
    requestId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const visible = {
        id,
        deletedAt: null,
        project: readableProjects(actorId),
      };
      const scope = await tx.task.findFirst({
        where: visible,
        select: { projectId: true },
      });
      if (!scope) throw new NotFoundException();
      const project = await authorizeProjectWrite(
        tx,
        actorId,
        scope.projectId,
        dto ? "writeTask" : "manage",
      );
      const where = {
        ...visible,
        projectId: project.id,
        workspaceId: project.workspaceId,
      };
      const task = await tx.task.findFirst({
        where,
        include: { project: { select: { key: true } } },
      });
      if (!task) throw new NotFoundException();
      if (task.archivedAt) throw new ConflictException();
      const version = versionHeader(header);
      if (task.version !== version) throw new TaskVersionConflict();
      const data: Prisma.TaskUncheckedUpdateManyInput = {
        version: { increment: 1 },
      };
      const changes: Prisma.InputJsonObject[] = [];
      if (dto) {
        for (const field of [
          "title",
          "description",
          "statusId",
          "priority",
          "assigneeId",
          "startDate",
          "dueDate",
        ] as const) {
          const value = dto[field];
          if (value === undefined) continue;
          const next =
            (field === "startDate" || field === "dueDate") && value
              ? new Date(value).toISOString()
              : value;
          const prev =
            task[field] instanceof Date
              ? task[field].toISOString()
              : task[field];
          if (next === prev) continue;
          Object.assign(data, { [field]: next });
          changes.push(
            field === "description" || field === "title"
              ? { field }
              : { field, from: prev, to: next },
          );
        }
        if (!Object.values(dto).some((v) => v !== undefined))
          throw new InvalidDtoException();
        const start =
          dto.startDate === undefined
            ? task.startDate
            : dto.startDate && new Date(dto.startDate);
        const due =
          dto.dueDate === undefined
            ? task.dueDate
            : dto.dueDate && new Date(dto.dueDate);
        if (start && due && due < start) throw new InvalidDtoException();
        await requireAssignee(
          tx,
          project.id,
          project.workspaceId,
          dto.assigneeId,
        );
        if (dto.statusId && dto.statusId !== task.statusId) {
          const status = await tx.projectStatus.findFirst({
            where: { projectId: project.id, id: dto.statusId },
            select: { category: true },
          });
          if (!status) throw new InvalidDtoException();
          data.completedAt =
            status.category === "DONE"
              ? (task.completedAt ?? new Date())
              : null;
        }
      } else data.deletedAt = new Date();
      const [updated] = await tx.task.updateManyAndReturn({
        where: { ...where, version, archivedAt: null },
        data,
      });
      if (!updated) {
        if (!(await tx.task.findFirst({ where, select: { id: true } })))
          throw new NotFoundException();
        throw new TaskVersionConflict();
      }
      await tx.taskActivity.create({
        data: {
          workspaceId: project.workspaceId,
          taskId: id,
          actorId,
          action: dto ? "UPDATED" : "DELETED",
          change: dto ? { changes } : {},
        },
      });
      if (!dto)
        await tx.auditLog.create({
          data: {
            workspaceId: project.workspaceId,
            actorId,
            action: "TASK_DELETED",
            targetType: "Task",
            targetId: id,
            requestId,
            details: { version: updated.version },
          },
        });
      return detail(updated, task.project.key + "-" + task.number);
    });
  }
  async read(actorId: string, id: string) {
    const row = await this.db.task.findFirst({
      where: { id, deletedAt: null, project: readableProjects(actorId) },
      include: { project: { select: { key: true } } },
    });
    if (!row) throw new NotFoundException();
    const { project, ...task } = row;
    return detail(task, project.key + "-" + task.number);
  }
}
