import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { sessionRequest } from "../auth/session";
import {
  projectError,
  projectPath,
  projectUrl,
  type Project,
} from "./project-api";
import { openWorkspacePage } from "../workspaces/workspace-notice";
import type { Workspace } from "../workspaces/workspace-api";

export function ProjectForm({
  actorId,
  workspace,
  project,
  cancel,
  refresh,
}: {
  actorId: string;
  workspace: Workspace;
  project?: Project;
  cancel: () => void;
  refresh: () => Promise<void>;
}) {
  const [original] = useState(project);
  const [visibility, setVisibility] = useState<Project["visibility"]>(
    project?.visibility ?? "WORKSPACE",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [start, setStart] = useState(project?.startDate?.slice(0, 10) ?? "");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const fields = {
      name: value("name"),
      visibility: value("visibility"),
      description: value("description") || (project ? null : undefined),
      startDate: start || (project ? null : undefined),
      dueDate: value("dueDate") || (project ? null : undefined),
    };
    let payload: object = { ...fields, key: value("key").toUpperCase() };
    if (original) {
      const initial = {
        name: original.name,
        visibility: original.visibility,
        description: original.description?.trim() || null,
        startDate: original.startDate?.slice(0, 10) ?? null,
        dueDate: original.dueDate?.slice(0, 10) ?? null,
      };
      const changed = Object.entries(fields).filter(
        ([field, next]) => initial[field as keyof typeof initial] !== next,
      );
      if (!changed.length) {
        cancel();
        return;
      }
      payload = Object.fromEntries(changed);
    }
    setPending(true);
    setError("");
    try {
      const response = await sessionRequest(
        actorId,
        project
          ? projectPath(project.id)
          : "/workspaces/" + encodeURIComponent(workspace.id) + "/projects",
        project ? "PATCH" : "POST",
        payload,
      );
      const result: Project = await response.json();
      openWorkspacePage(
        actorId,
        projectUrl(workspace.slug, result.id),
        project ? "Project settings saved." : "Project created.",
        true,
      );
    } catch (cause) {
      setError(
        projectError(
          cause,
          project
            ? undefined
            : "This project key is already in use. Choose another key.",
        ),
      );
      await refresh();
      setPending(false);
    }
  }
  return (
    <form className="ws-form project-form" onSubmit={submit}>
      <fieldset disabled={pending}>
        <legend>{project ? "Project settings" : "Create project"}</legend>
        <div className="field">
          <label htmlFor="project-name">Project name</label>
          <input
            id="project-name"
            autoFocus
            name="name"
            required
            maxLength={150}
            defaultValue={original?.name}
          />
        </div>
        {!project && (
          <div className="field">
            <label htmlFor="project-key">Project key</label>
            <input
              id="project-key"
              name="key"
              required
              minLength={2}
              maxLength={12}
              pattern="[a-zA-Z0-9]{2,12}"
              aria-describedby="key-hint"
            />
            <p className="field-hint" id="key-hint">
              2–12 letters or digits. The key is permanent.
            </p>
          </div>
        )}
        <div className="field">
          <label htmlFor="visibility">Visibility</label>
          <select
            id="visibility"
            name="visibility"
            value={visibility}
            onChange={(e) =>
              setVisibility(e.target.value as Project["visibility"])
            }
            aria-describedby="visibility-help"
          >
            <option value="WORKSPACE">Workspace</option>
            <option value="PRIVATE">Private</option>
          </select>
          <p className="field-hint" id="visibility-help">
            {visibility === "PRIVATE"
              ? "Only the workspace owner and assigned project members can see this project."
              : "Workspace owners, admins and members can see this project. Guests need a project role."}
          </p>
        </div>
        <div className="field">
          <label htmlFor="description">Description (optional)</label>
          <textarea
            id="description"
            name="description"
            rows={3}
            maxLength={10000}
            defaultValue={original?.description ?? ""}
          />
        </div>
        <div className="project-dates">
          <div className="field">
            <label htmlFor="start">Start date (optional)</label>
            <input
              id="start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="due">Due date (optional)</label>
            <input
              id="due"
              type="date"
              name="dueDate"
              min={start || undefined}
              defaultValue={original?.dueDate?.slice(0, 10)}
            />
          </div>
        </div>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <div className="ws-actions">
          <Button type="submit">
            {pending ? "Saving…" : project ? "Save changes" : "Create project"}
          </Button>
          <button type="button" className="ws-action" onClick={cancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
