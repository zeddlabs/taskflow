import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database.module";
import { AuthModule } from "../auth/auth.module";
import { TasksService } from "./tasks.service";
import { TasksController } from "./tasks.controller";
import { TaskListService } from "./task-list.service";
import { TaskDiscussionService } from "./task-discussion.service";
@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [TasksController],
  providers: [TasksService, TaskListService, TaskDiscussionService],
})
export class TasksModule {}
