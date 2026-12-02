import type { Prisma } from "../generated/prisma/client";

// The caller authorizes the write and inserts the task in this same transaction.
export async function allocateTaskNumber(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  projectId: string,
) {
  const project = await tx.project.update({
    where: {
      workspaceId_id: { workspaceId, id: projectId },
      archivedAt: null,
      workspace: { archivedAt: null },
    },
    data: { nextTaskNumber: { increment: 1 } },
    select: { key: true, nextTaskNumber: true },
  });
  const number = project.nextTaskNumber - 1;
  return { number, key: project.key + "-" + number };
}
