import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client";
import { lockWorkspaceForMember } from "../workspaces/workspace-policy";
import type {
  WorkspaceRole,
  ProjectVisibility,
  ProjectRole,
} from "../generated/prisma/enums";

export function canManageProject(
  role: WorkspaceRole,
  visibility: ProjectVisibility,
  grant?: ProjectRole,
) {
  return (
    role === "OWNER" ||
    (role === "ADMIN" && visibility === "WORKSPACE") ||
    (role !== "GUEST" && grant === "MANAGER")
  );
}

export function canCreateProject(
  role: WorkspaceRole,
  allowMemberCreateProjects: boolean,
) {
  return (
    role === "OWNER" ||
    role === "ADMIN" ||
    (role === "MEMBER" && allowMemberCreateProjects)
  );
}

// All project and workspace membership writes acquire the same workspace lock.
export async function authorizeProjectWrite(
  tx: Prisma.TransactionClient,
  actorId: string,
  projectId: string,
  action: "manage" | "createTask" = "manage",
) {
  const where = { id: projectId, ...readableProjects(actorId) };
  const scope = await tx.project.findFirst({
    where,
    select: { workspaceId: true },
  });
  if (!scope) throw new NotFoundException();
  const role = await lockWorkspaceForMember(tx, actorId, scope.workspaceId);
  const project = await tx.project.findFirst({
    where: { ...where, workspaceId: scope.workspaceId },
    select: {
      id: true,
      workspaceId: true,
      visibility: true,
      archivedAt: true,
      startDate: true,
      dueDate: true,
      members: { where: { userId: actorId }, select: { role: true } },
    },
  });
  if (!project) throw new NotFoundException();
  const manages = canManageProject(
    role,
    project.visibility,
    project.members[0]?.role,
  );
  const grant = project.members[0]?.role;
  const contributes =
    grant === "CONTRIBUTOR" ||
    (role === "MEMBER" && !grant && project.visibility === "WORKSPACE");
  if (!manages && !(action === "createTask" && contributes))
    throw new ForbiddenException();
  if (project.archivedAt) throw new ConflictException();
  return project;
}

// ProjectMember's composite foreign keys require current membership in this
// project's workspace. Workspace owners retain access without a project role.
export function readableProjects(userId: string): Prisma.ProjectWhereInput {
  return {
    workspace: { archivedAt: null },
    OR: [
      { workspace: { members: { some: { userId, role: "OWNER" } } } },
      {
        visibility: "WORKSPACE",
        workspace: {
          members: { some: { userId, role: { in: ["ADMIN", "MEMBER"] } } },
        },
      },
      { members: { some: { userId } } },
    ],
  };
}
