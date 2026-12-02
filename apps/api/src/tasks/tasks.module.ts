import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database.module";
import { AuthModule } from "../auth/auth.module";
import { TasksService } from "./tasks.service";
import { TasksController } from "./tasks.controller";
@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [TasksController],
  providers: [TasksService],
})
export class TasksModule {}
