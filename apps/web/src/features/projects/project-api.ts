import { ApiError, errorMessage } from "../auth/session";
import { workspaceUrl } from "../workspaces/workspace-api";
export type Project = {
  id: string;
  workspaceId: string;
  key: string;
  name: string;
  description: string | null;
  visibility: "PRIVATE" | "WORKSPACE";
  startDate: string | null;
  dueDate: string | null;
  archivedAt: string | null;
};
export type Grant = {
  userId: string;
  name: string;
  role: "VIEWER" | "CONTRIBUTOR" | "MANAGER";
};
export const projectUrl = (slug: string, id: string) =>
  workspaceUrl(slug) + "/projects/" + encodeURIComponent(id);
export const projectPath = (id: string) =>
  "/projects/" + encodeURIComponent(id);
export function projectError(
  error: unknown,
  conflict = "This project changed. Reload it and try again.",
) {
  if (error instanceof ApiError) {
    if (error.status === 404)
      return "This project is unavailable in this workspace.";
    if (error.status === 403)
      return "Your current access does not allow this action.";
    if (error.status === 409) return conflict;
    if (error.status === 400)
      return "Check the project fields and date range, then try again.";
    return errorMessage(error);
  }
  return "Could not reach the project. Check your connection and try again.";
}
