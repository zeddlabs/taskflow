import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ArrowRight, Folder } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ApiError, workspaceRequest } from "../auth/session";
import type { Workspace } from "../workspaces/workspace-api";
import { ProjectForm } from "./project-form";
import { projectError, projectUrl, type Project } from "./project-api";
import "./projects.css";

export function ProjectDirectory({
  actorId,
  workspace,
}: {
  actorId: string;
  workspace: Workspace;
}) {
  const [creating, setCreating] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useInfiniteQuery({
    queryKey: ["projects", actorId, workspace.id, "directory"],
    initialPageParam: "",
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      const query = new URLSearchParams({ limit: "25" });
      if (pageParam) query.set("cursor", pageParam);
      const response = await workspaceRequest(
        actorId,
        "/" + encodeURIComponent(workspace.id) + "/projects?" + query,
        "GET",
        undefined,
        signal,
      );
      return (await response.json()) as {
        data: Project[];
        canCreate: boolean;
        pageInfo: { nextCursor: string | null };
      };
    },
    getNextPageParam: (page) => page.pageInfo.nextCursor,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const accessLost =
    list.error instanceof ApiError &&
    [401, 403, 404].includes(list.error.status);
  const canCreate = list.data?.pages[0].canCreate;
  const refresh = async () => {
    await list.refetch();
  };
  return (
    <section
      className="ws-directory"
      aria-labelledby="projects-heading"
      id="projects"
    >
      <div className="ws-heading">
        <h2 id="projects-heading">Projects</h2>
        {canCreate && !creating && !list.isError && (
          <Button ref={trigger} onClick={() => setCreating(true)}>
            Create project
          </Button>
        )}
      </div>
      {list.isError && (accessLost || !list.isFetchNextPageError) ? (
        <div>
          <p role="alert">{projectError(list.error)}</p>
          <button className="ws-action" onClick={refresh}>
            Try again
          </button>
        </div>
      ) : list.isPending ? (
        <p role="status">Loading projects…</p>
      ) : (
        <>
          {creating && canCreate && (
            <ProjectForm
              actorId={actorId}
              workspace={workspace}
              refresh={refresh}
              cancel={() => {
                setCreating(false);
                requestAnimationFrame(() => trigger.current?.focus());
              }}
            />
          )}
          {rows.length ? (
            <ul className="ws-list">
              {rows.map((p) => (
                <li key={p.id}>
                  <Link
                    prefetch={false}
                    href={projectUrl(workspace.slug, p.id)}
                  >
                    <Folder aria-hidden="true" size={18} />
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.key}</small>
                    </div>
                    <span>
                      {p.visibility === "PRIVATE" ? "Private" : "Workspace"}
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            !creating && (
              <p>
                {canCreate
                  ? "Create the first project to organize work in this workspace."
                  : "You have no visible projects in this workspace."}
              </p>
            )
          )}
          {list.isFetchNextPageError && (
            <p role="alert">{projectError(list.error)}</p>
          )}
          {list.hasNextPage && (
            <button
              className="ws-action"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {list.isFetchingNextPage ? "Loading…" : "Load more projects"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
