import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsString,
  IsEnum,
  Length,
  MaxLength,
  IsDateString,
  ValidateIf,
  IsOptional,
} from "class-validator";
import { TaskPriority } from "../generated/prisma/enums";
export class CreateTaskDto {
  @ApiProperty({ maxLength: 250 })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Length(1, 250)
  title!: string;
  @ApiPropertyOptional({ maxLength: 10000 })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string;
  @ApiPropertyOptional({ enum: TaskPriority, default: TaskPriority.MEDIUM })
  @ValidateIf((_, v) => v !== undefined)
  @IsEnum(TaskPriority)
  priority?: TaskPriority;
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @Length(1, 100)
  statusId?: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  assigneeId?: string;
  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString({ strict: true })
  startDate?: string;
  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString({ strict: true })
  dueDate?: string;
}
export class UpdateTaskDto extends PartialType(CreateTaskDto, {
  skipNullProperties: false,
}) {}

export class TaskDetail {
  @ApiProperty() id!: string;
  @ApiProperty() workspaceId!: string;
  @ApiProperty() projectId!: string;
  @ApiProperty() key!: string;
  @ApiProperty() title!: string;
  @ApiProperty() statusId!: string;
  @ApiProperty() reporterId!: string;
  @ApiProperty() sortKey!: string;
  @ApiProperty({ enum: TaskPriority }) priority!: TaskPriority;
  @ApiProperty() number!: number;
  @ApiProperty() version!: number;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: String, nullable: true }) assigneeId!: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  startDate!: Date | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  dueDate!: Date | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  archivedAt!: Date | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  deletedAt!: Date | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  completedAt!: Date | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}
