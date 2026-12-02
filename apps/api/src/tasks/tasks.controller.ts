import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiTags,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiConflictResponse,
  ApiBadRequestResponse,
  ApiTooManyRequestsResponse,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { parse } from "cookie";
import { accessCookie, csrfHeader } from "../auth/auth.config";
import { AuthService } from "../auth/auth.service";
import { AuthWriteGuard } from "../auth/auth-write.guard";
import { problemResponse, requestIdResponseHeaders } from "../http/openapi";
import { TasksService } from "./tasks.service";
import { CreateTaskDto, TaskDetail } from "./tasks.dto";
const headers = {
  ...requestIdResponseHeaders,
  ETag: { description: "Quoted task version", schema: { type: "string" } },
};
@ApiTags("Tasks")
@ApiCookieAuth()
@ApiUnauthorizedResponse(problemResponse("A current session is required."))
@ApiNotFoundResponse(problemResponse("Task or project unavailable."))
@Controller()
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly auth: AuthService,
  ) {}
  private async actor(req: Request) {
    return (
      await this.auth.activeSession(
        parse(req.headers.cookie ?? "")[accessCookie],
      )
    ).user.id;
  }
  @Post("projects/:pid/tasks")
  @UseGuards(AuthWriteGuard)
  @Header("Cache-Control", "no-store")
  @ApiHeader({ name: csrfHeader, required: true })
  @ApiCreatedResponse({
    type: TaskDetail,
    headers: { ...headers, Location: { schema: { type: "string" } } },
  })
  @ApiBadRequestResponse(
    problemResponse("Invalid task fields, dates, status or assignee."),
  )
  @ApiForbiddenResponse(
    problemResponse("Task creation permission and session proof required."),
  )
  @ApiConflictResponse(problemResponse("Project is archived."))
  @ApiTooManyRequestsResponse(problemResponse("Rate limit reached."))
  async create(
    @Req() req: Request,
    @Param("pid") pid: string,
    @Body() dto: CreateTaskDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const task = await this.tasks.create(await this.actor(req), pid, dto);
    res.location("/api/v1/tasks/" + task.id);
    res.setHeader("ETag", '"' + task.version + '"');
    return task;
  }
  @Get("tasks/:tid")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TaskDetail, headers })
  async read(
    @Req() req: Request,
    @Param("tid") tid: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const task = await this.tasks.read(await this.actor(req), tid);
    res.setHeader("ETag", '"' + task.version + '"');
    return task;
  }
}
