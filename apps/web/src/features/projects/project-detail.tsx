import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "../../components/ui/button";
import { ApiError, sessionRequest } from "../auth/session";
import { type Workspace } from "../workspaces/workspace-api";
import { openWorkspacePage } from "../workspaces/workspace-notice";
import { projectPath, projectError, type Project } from "./project-api";
import { ProjectForm } from "./project-form";
import { ProjectAccess } from "./project-access";

export function ProjectDetail({
  actorId,
  workspace,
  id,
  notice,
  back,
}: {
  actorId: string;
  workspace: Workspace;
  id: string;
  notice: string;
  back: string;
}) {
  const client = useQueryClient();
  const scope = ["projects", actorId, workspace.id, id];
  const path = projectPath(id);
  const detail = useQuery({
    queryKey: [...scope, "detail"],
    retry: false,
    queryFn: async ({ signal }) => {
      const p = (await (
        await sessionRequest(actorId, path, "GET", undefined, signal)
      ).json()) as Project & { canManage: boolean };
      if (p.workspaceId !== workspace.id) throw new ApiError(404);
      return p;
    },
  });
  const statuses = useQuery({
    queryKey: [...scope, "statuses"],
    enabled: detail.isSuccess,
    retry: false,
    queryFn: async ({ signal }) =>
      (await (
        await sessionRequest(
          actorId,
          path + "/statuses",
          "GET",
          undefined,
          signal,
        )
      ).json()) as { id: string; name: string }[],
  });
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const settings = useRef<HTMLButtonElement>(null);
  const archive = useRef<HTMLButtonElement>(null);
  async function refresh() {
    await client.invalidateQueries({
      queryKey: ["projects", actorId, workspace.id],
    });
  }
  const project = detail.data;
  const backlink = (
    <Link className="ws-back" href={back}>
      <ArrowLeft size={16} aria-hidden="true" />
      Projects in {workspace.name}
    </Link>
  );
  if (detail.isPending) return <p role="status">Opening project…</p>;
  if (detail.isError || !project)
    return (
      <div className="ws-view">
        {backlink}
        <h1>Project unavailable</h1>
        <p role="alert">{projectError(detail.error)}</p>
        <button className="ws-action" onClick={() => void refresh()}>
          Try again
        </button>
      </div>
    );
  async function archiveProject() {
    setBusy(true);
    setError("");
    try {
      await sessionRequest(actorId, path + "/archive", "POST");
      openWorkspacePage(actorId, back, "Project archived.", true);
    } catch (cause) {
      setError(projectError(cause));
      await refresh();
      setBusy(false);
    }
  }
  return (
    <article className="ws-view project-detail">
      {backlink}
      <h1>{project.name}</h1>
      <div className="project-meta">
        <strong>{project.key}</strong>
        <span>
          {project.visibility === "PRIVATE"
            ? "Private project"
            : "Workspace project"}
        </span>
        {project.archivedAt && <strong>Archived</strong>}
      </div>
      {notice && (
        <p role="status" className="ws-message">
          {notice}
        </p>
      )}
      {project.description && (
        <p className="project-description">{project.description}</p>
      )}
      {(project.startDate || project.dueDate) && (
        <dl className="details">
          {[
            ["Start date", project.startDate],
            ["Due date", project.dueDate],
          ].map(
            ([label, date]) =>
              date && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <time dateTime={date.slice(0, 10)}>
                      {date.slice(0, 10)}
                    </time>
                  </dd>
                </div>
              ),
          )}
        </dl>
      )}
      {project.canManage && !edit && (
        <button
          className="ws-action"
          ref={settings}
          onClick={() => setEdit(true)}
        >
          Edit project settings
        </button>
      )}
      {project.canManage && edit && (
        <>
          <ProjectForm
            actorId={actorId}
            workspace={workspace}
            project={project}
            refresh={refresh}
            cancel={() => {
              setEdit(false);
              setConfirm(false);
              requestAnimationFrame(() => settings.current?.focus());
            }}
          />
          <section className="ws-archive">
            <h2>Archive project</h2>
            <p>
              Archiving removes the project from the directory and makes its
              settings and membership read-only.
            </p>
            {confirm ? (
              <>
                <p id="archive-question">Archive {project.name}?</p>
                <div className="ws-links">
                  <button
                    autoFocus
                    disabled={busy}
                    className="ws-action"
                    onClick={() => {
                      setConfirm(false);
                      requestAnimationFrame(() => archive.current?.focus());
                    }}
                  >
                    Keep project
                  </button>
                  <Button
                    disabled={busy}
                    aria-describedby="archive-question"
                    onClick={archiveProject}
                  >
                    {busy ? "Archiving…" : "Confirm archive"}
                  </Button>
                </div>
              </>
            ) : (
              <button
                className="ws-action"
                ref={archive}
                onClick={() => setConfirm(true)}
              >
                Archive project
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </section>
        </>
      )}
      <section className="ws-directory" aria-labelledby="workflow-heading">
        <div className="ws-heading">
          <h2 id="workflow-heading">Workflow statuses</h2>
        </div>
        {statuses.isError ? (
          <div>
            <p role="alert">{projectError(statuses.error)}</p>
            <button className="ws-action" onClick={() => void refresh()}>
              Reload workflow
            </button>
          </div>
        ) : statuses.isPending ? (
          <p role="status">Loading workflow…</p>
        ) : (
          <ol className="project-workflow">
            {statuses.data.map((s) => (
              <li key={s.id}>{s.name}</li>
            ))}
          </ol>
        )}
      </section>
      <ProjectAccess
        actorId={actorId}
        project={project}
        canManage={project.canManage}
        refresh={refresh}
      />
    </article>
  );
}
