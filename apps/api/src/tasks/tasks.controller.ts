import {
  applyDecorators,
  Delete,
  HttpCode,
  Patch,
  Body,
  Controller,
  Get,
  Header,
  Query,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiResponse,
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
import { CreateTaskDto, UpdateTaskDto, TaskDetail } from "./tasks.dto";
import { requestIdHeader } from "../http/request-log";
import { TaskListService } from "./task-list.service";
import { TaskListQuery, TaskPage } from "./task-list.dto";
import { TaskDiscussionService } from "./task-discussion.service";
import {
  ActivityPage,
  CommentPage,
  TaskCommentView,
  CommentInput,
  DiscussionQuery,
} from "./task-discussion.dto";
function CommentWrite() {
  return applyDecorators(
    UseGuards(AuthWriteGuard),
    ApiHeader({ name: csrfHeader, required: true }),
    ApiForbiddenResponse(
      problemResponse(
        "Project contribution permission, ownership for existing comments, and session proof required.",
      ),
    ),
    ApiConflictResponse(problemResponse("Task or project is archived.")),
    ApiTooManyRequestsResponse(problemResponse("Rate limit reached.")),
  );
}
const headers = {
  ...requestIdResponseHeaders,
  ETag: { description: "Quoted task version", schema: { type: "string" } },
};
function ConditionalWrite() {
  return applyDecorators(
    UseGuards(AuthWriteGuard),
    Header("Cache-Control", "no-store"),
    ApiHeader({ name: csrfHeader, required: true }),
    ApiHeader({
      name: "If-Match",
      required: true,
      description: 'Quoted current task version, for example "1".',
    }),
    ApiBadRequestResponse(
      problemResponse("Invalid fields or malformed version."),
    ),
    ApiForbiddenResponse(
      problemResponse("Insufficient project permission or session proof."),
    ),
    ApiConflictResponse(problemResponse("Task or project is archived.")),
    ApiResponse({
      status: 412,
      ...problemResponse("TASK_VERSION_CONFLICT. Refresh the task and retry."),
    }),
    ApiResponse({ status: 428, ...problemResponse("If-Match is required.") }),
    ApiTooManyRequestsResponse(problemResponse("Rate limit reached.")),
  );
}
@ApiTags("Tasks")
@ApiCookieAuth()
@ApiUnauthorizedResponse(problemResponse("A current session is required."))
@ApiNotFoundResponse(problemResponse("Task or project unavailable."))
@Controller()
export class TasksController {
  constructor(
    private readonly discussion: TaskDiscussionService,
    private readonly tasks: TasksService,
    private readonly taskList: TaskListService,
    private readonly auth: AuthService,
  ) {}
  private async actor(req: Request) {
    return (
      await this.auth.activeSession(
        parse(req.headers.cookie ?? "")[accessCookie],
      )
    ).user.id;
  }
  @Get("projects/:pid/tasks")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: TaskPage, headers: requestIdResponseHeaders })
  @ApiBadRequestResponse(
    problemResponse("Invalid filters, ordering or cursor."),
  )
  async list(
    @Req() req: Request,
    @Param("pid") pid: string,
    @Query() query: TaskListQuery,
  ) {
    return this.taskList.list(await this.actor(req), pid, query);
  }
  @Get("tasks/:tid/comments")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: CommentPage })
  @ApiBadRequestResponse(problemResponse("Invalid page limit or cursor."))
  async comments(
    @Req() req: Request,
    @Param("tid") id: string,
    @Query() query: DiscussionQuery,
  ) {
    return this.discussion.page(await this.actor(req), id, "comments", query);
  }
  @Get("tasks/:tid/activities")
  @Header("Cache-Control", "no-store")
  @ApiOkResponse({ type: ActivityPage })
  @ApiBadRequestResponse(problemResponse("Invalid page limit or cursor."))
  async activities(
    @Req() req: Request,
    @Param("tid") id: string,
    @Query() query: DiscussionQuery,
  ) {
    return this.discussion.page(await this.actor(req), id, "activities", query);
  }
  @Post("tasks/:tid/comments")
  @Header("Cache-Control", "no-store")
  @CommentWrite()
  @ApiCreatedResponse({ type: TaskCommentView })
  @ApiBadRequestResponse(problemResponse("Invalid comment content."))
  async addComment(
    @Req() req: Request,
    @Param("tid") id: string,
    @Body() dto: CommentInput,
  ) {
    return this.discussion.create(await this.actor(req), id, dto.content);
  }
  @Patch("comments/:cid")
  @Header("Cache-Control", "no-store")
  @CommentWrite()
  @ApiOkResponse({ type: TaskCommentView })
  @ApiBadRequestResponse(problemResponse("Invalid comment content."))
  async editComment(
    @Req() req: Request,
    @Param("cid") id: string,
    @Body() dto: CommentInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.discussion.change(
      await this.actor(req),
      id,
      dto.content,
      String(res.getHeader(requestIdHeader)),
    );
  }
  @Delete("comments/:cid")
  @Header("Cache-Control", "no-store")
  @CommentWrite()
  @HttpCode(204)
  @ApiResponse({ status: 204, description: "Comment soft-deleted." })
  async deleteComment(
    @Req() req: Request,
    @Param("cid") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.discussion.change(
      await this.actor(req),
      id,
      null,
      String(res.getHeader(requestIdHeader)),
    );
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
  @Patch("tasks/:tid")
  @ConditionalWrite()
  @ApiOkResponse({ type: TaskDetail, headers })
  async update(
    @Req() req: Request,
    @Param("tid") id: string,
    @Body() dto: UpdateTaskDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const task = await this.tasks.mutate(
      await this.actor(req),
      id,
      req.get("If-Match"),
      dto,
      String(res.getHeader(requestIdHeader)),
    );
    res.setHeader("ETag", '"' + task.version + '"');
    return task;
  }
  @Delete("tasks/:tid")
  @ConditionalWrite()
  @HttpCode(204)
  @ApiResponse({ status: 204, description: "Task deleted.", headers })
  async remove(
    @Req() req: Request,
    @Param("tid") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const task = await this.tasks.mutate(
      await this.actor(req),
      id,
      req.get("If-Match"),
      null,
      String(res.getHeader(requestIdHeader)),
    );
    res.setHeader("ETag", '"' + task.version + '"');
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
