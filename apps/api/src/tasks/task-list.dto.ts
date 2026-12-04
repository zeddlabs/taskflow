import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PickType,
} from "@nestjs/swagger";
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
} from "class-validator";
import { TaskPriority } from "../generated/prisma/enums";
import {
  WorkspaceListQuery,
  WorkspacePageInfo,
} from "../workspaces/workspaces.dto";
import { TaskDetail } from "./tasks.dto";

const sorts = [
  "updatedAt_desc",
  "updatedAt_asc",
  "number_desc",
  "number_asc",
] as const;
export class TaskListQuery extends OmitType(WorkspaceListQuery, [
  "sort",
] as const) {
  @ApiPropertyOptional({ enum: [...sorts], default: "updatedAt_desc" })
  @IsIn(sorts)
  sort: (typeof sorts)[number] = "updatedAt_desc";

  @ApiPropertyOptional({
    description:
      "Literal case-insensitive title substring or exact project task key.",
  })
  @IsOptional()
  @IsString()
  @Length(1, 250)
  q?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  statusId?: string;
  @ApiPropertyOptional({ enum: TaskPriority })
  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 100)
  assigneeId?: string;

  @ApiPropertyOptional({
    format: "date-time",
    description: "Inclusive lower bound with timezone.",
  })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  dueFrom?: string;
  @ApiPropertyOptional({
    format: "date-time",
    description: "Inclusive upper bound with timezone.",
  })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  dueTo?: string;
}
export class TaskListItem extends PickType(TaskDetail, [
  "id",
  "key",
  "number",
  "title",
  "statusId",
  "priority",
  "assigneeId",
  "dueDate",
  "updatedAt",
  "version",
] as const) {}
export class TaskPage {
  @ApiProperty({ type: [TaskListItem] }) data!: TaskListItem[];
  @ApiProperty({ type: WorkspacePageInfo }) pageInfo!: WorkspacePageInfo;
}
