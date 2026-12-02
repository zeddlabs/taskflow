import { ProtectedPage } from "../../../../../features/auth/protected-page";
export const metadata = { title: "Project | TaskFlow" };
export default async function ProjectPage({
  params,
}: {
  params: Promise<{ workspaceSlug: string; projectId: string }>;
}) {
  const { workspaceSlug, projectId } = await params;
  return (
    <ProtectedPage view="project" slug={workspaceSlug} projectId={projectId} />
  );
}
