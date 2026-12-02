import { Injectable, NotFoundException } from "@nestjs/common";
import type { Task } from "../generated/prisma/client";
import { DatabaseService } from "../database.service";
import { InvalidDtoException } from "../http/problem-details";
import {
  authorizeProjectWrite,
  readableProjects,
} from "../projects/project-policy";
import { allocateTaskNumber } from "./task-number";
import { CreateTaskDto, TaskDetail } from "./tasks.dto";
function detail(task: Task, key: string): TaskDetail {
  return { ...task, key, sortKey: task.sortKey.toFixed(15) };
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
        "createTask",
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
      if (
        dto.assigneeId &&
        !(await tx.project.findFirst({
          where: {
            id: projectId,
            workspaceId,
            ...readableProjects(dto.assigneeId),
          },
          select: { id: true },
        }))
      )
        throw new InvalidDtoException();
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
