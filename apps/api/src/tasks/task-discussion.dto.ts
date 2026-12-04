import { ApiProperty, OmitType } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";
import {
  WorkspaceListQuery,
  WorkspacePageInfo,
} from "../workspaces/workspaces.dto";

export class DiscussionQuery extends OmitType(WorkspaceListQuery, [
  "sort",
] as const) {}
export class CommentInput {
  @ApiProperty({
    minLength: 1,
    maxLength: 10000,
    description: "Plain text. Must contain a non-whitespace character.",
  })
  @IsString()
  @Length(1, 10000)
  @Matches(/\S/)
  content!: string;
}
export class TaskCommentView {
  @ApiProperty() id!: string;
  @ApiProperty() taskId!: string;
  @ApiProperty() authorId!: string;
  @ApiProperty() content!: string;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  editedAt!: Date | null;
}
export class ActivityView {
  @ApiProperty() id!: string;
  @ApiProperty() taskId!: string;
  @ApiProperty({ type: String, nullable: true }) actorId!: string | null;
  @ApiProperty() action!: string;
  @ApiProperty({
    type: Object,
    description: "Task field deltas or the affected comment ID.",
  })
  change!: object;
  @ApiProperty() createdAt!: Date;
}
export class CommentPage {
  @ApiProperty({ type: [TaskCommentView] }) data!: TaskCommentView[];
  @ApiProperty({ type: WorkspacePageInfo }) pageInfo!: WorkspacePageInfo;
}
export class ActivityPage {
  @ApiProperty({ type: [ActivityView] }) data!: ActivityView[];
  @ApiProperty({ type: WorkspacePageInfo }) pageInfo!: WorkspacePageInfo;
}
