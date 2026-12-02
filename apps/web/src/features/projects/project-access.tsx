import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { workspaceRequest, sessionRequest } from "../auth/session";
import { readDirectory } from "../workspaces/workspace-directory";
import type { Member } from "../workspaces/team-controls";
import {
  projectError,
  projectPath,
  type Project,
  type Grant,
} from "./project-api";

function RoleOptions({ guest }: { guest: boolean }) {
  return (
    <>
      <option value="VIEWER">Viewer</option>
      <option value="CONTRIBUTOR">Contributor</option>
      {!guest && <option value="MANAGER">Manager</option>}
    </>
  );
}
export function ProjectAccess({
  actorId,
  project,
  canManage,
  refresh,
}: {
  actorId: string;
  project: Project;
  canManage: boolean;
  refresh: () => Promise<void>;
}) {
  const path = projectPath(project.id) + "/members";
  const scope = ["projects", actorId, project.workspaceId, project.id];
  const list = useQuery({
    queryKey: [...scope, "members"],
    retry: false,
    queryFn: ({ signal }) =>
      readDirectory<Grant>((query) =>
        sessionRequest(actorId, path + query, "GET", undefined, signal),
      ),
  });
  const people = useQuery({
    queryKey: ["workspaces", actorId, project.workspaceId, "members"],
    enabled: canManage,
    retry: false,
    queryFn: ({ signal }) =>
      readDirectory<Member>((q) =>
        workspaceRequest(
          actorId,
          "/" + encodeURIComponent(project.workspaceId) + "/members" + q,
          "GET",
          undefined,
          signal,
        ),
      ),
  });
  const [editor, setEditor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState("");
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const writing = useRef(false);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  function cancel() {
    const target = editor;
    setAdding(false);
    setSelected("");
    setEditor(null);
    setRemoving(false);
    setError("");
    requestAnimationFrame(() =>
      (adding
        ? addTrigger.current
        : document.getElementById("edit-project-role-" + target)
      )?.focus(),
    );
  }
  async function write(
    method: string,
    target: string,
    data: object | undefined,
    success: string,
  ) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await sessionRequest(actorId, path + target, method, data);
      setAdding(false);
      setSelected("");
      setEditor(null);
      setRemoving(false);
      setMessage(success);
    } catch (cause) {
      setError(
        projectError(
          cause,
          "Project access has changed. Check the current members before trying again.",
        ),
      );
    } finally {
      await refresh();
      writing.current = false;
      setBusy(false);
      requestAnimationFrame(() => feedback.current?.focus());
    }
  }
  if (list.isError)
    return (
      <div>
        <p role="alert">{projectError(list.error)}</p>
        <button className="ws-action" onClick={() => void refresh()}>
          Reload project access
        </button>
      </div>
    );
  if (list.isPending) return <p role="status">Loading project members…</p>;
  const members = list.data;
  const directory = people.data ?? [];
  const eligible = directory.filter(
    (p) => !members.some((m) => m.userId === p.userId),
  );
  function display(p: { name: string; userId: string }) {
    return (directory.length ? directory : members).filter(
      (m) => m.name === p.name,
    ).length > 1
      ? p.name + " (" + p.userId + ")"
      : p.name;
  }
  function submit(
    event: FormEvent<HTMLFormElement>,
    person: { userId: string; name: string },
    add: boolean,
  ) {
    event.preventDefault();
    const role = String(new FormData(event.currentTarget).get("role"));
    void write(
      add ? "POST" : "PATCH",
      add ? "" : "/" + encodeURIComponent(person.userId),
      add ? { role, userId: person.userId } : { role },
      (add ? "Access granted to " : "Role updated for ") +
        display(person) +
        ".",
    );
  }
  return (
    <section
      className="ws-directory project-access team"
      aria-labelledby="access-heading"
    >
      <div className="ws-heading">
        <h2 id="access-heading">Project members</h2>
        {canManage && !adding && eligible.length > 0 && (
          <button
            type="button"
            className="ws-action"
            ref={addTrigger}
            disabled={busy}
            onClick={() => {
              setAdding(true);
              setEditor(null);
              setError("");
              setMessage("");
            }}
          >
            Add member
          </button>
        )}
      </div>
      {canManage && people.isError && (
        <div>
          <p role="alert">Workspace members could not be loaded.</p>
          <button className="ws-action" onClick={() => void people.refetch()}>
            Retry member directory
          </button>
        </div>
      )}
      {canManage && people.isPending && (
        <p role="status">Loading workspace members…</p>
      )}
      {canManage && people.isSuccess && !eligible.length && (
        <p className="field-hint">
          All current workspace members have project roles.
        </p>
      )}
      {canManage && adding && (
        <form
          className="team-invite"
          onSubmit={(e) => {
            const person = eligible.find((p) => p.userId === selected);
            if (person) submit(e, person, true);
            else e.preventDefault();
          }}
        >
          <fieldset disabled={busy}>
            <legend>Add a workspace member</legend>
            <div className="team-inputs">
              <div className="field">
                <label htmlFor="person">Workspace member</label>
                <select
                  autoFocus
                  id="person"
                  value={selected}
                  required
                  onChange={(e) => setSelected(e.target.value)}
                >
                  <option value="">Choose a member</option>
                  {eligible.map((p) => (
                    <option key={p.userId} value={p.userId}>
                      {display(p)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="new-role">Project role</label>
                <select
                  key={selected}
                  id="new-role"
                  name="role"
                  defaultValue="VIEWER"
                >
                  <RoleOptions
                    guest={
                      eligible.find((p) => p.userId === selected)?.role ===
                      "GUEST"
                    }
                  />
                </select>
              </div>
            </div>
            <div className="ws-links">
              <Button type="submit" disabled={!selected}>
                Grant access
              </Button>
              <button type="button" className="ws-action" onClick={cancel}>
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <p
        tabIndex={-1}
        ref={feedback}
        className={error ? "notice" : "ws-message"}
        role={error ? "alert" : "status"}
      >
        {error || message}
      </p>
      {members.length ? (
        <ul>
          {members.map((m) => (
            <li key={m.userId} className="team-row">
              <div className="team-line">
                <div className="team-name">
                  <strong>{display(m)}</strong>
                  {m.userId === actorId && <small>Your account</small>}
                </div>
                <span>{m.role[0] + m.role.slice(1).toLowerCase()}</span>
                {canManage && editor !== m.userId && (
                  <button
                    className="ws-action"
                    disabled={busy || !people.isSuccess}
                    id={"edit-project-role-" + m.userId}
                    onClick={() => {
                      setEditor(m.userId);
                      setAdding(false);
                      setRemoving(false);
                      setError("");
                      setMessage("");
                    }}
                    aria-label={"Edit access for " + display(m)}
                  >
                    Edit access
                  </button>
                )}
              </div>
              {canManage && editor === m.userId && (
                <div className="team-edit">
                  {removing ? (
                    <>
                      <p id="remove-help">
                        Remove {display(m)}’s explicit role in {project.name}?
                        Any access from their workspace role still applies.
                      </p>
                      <div className="ws-links">
                        <button
                          className="ws-action"
                          autoFocus
                          disabled={busy}
                          onClick={cancel}
                        >
                          Keep member
                        </button>
                        <Button
                          disabled={busy}
                          aria-describedby="remove-help"
                          onClick={() =>
                            void write(
                              "DELETE",
                              "/" + encodeURIComponent(m.userId),
                              undefined,
                              "Project role removed.",
                            )
                          }
                        >
                          Confirm removal
                        </Button>
                      </div>
                    </>
                  ) : (
                    <form onSubmit={(e) => submit(e, m, false)}>
                      <fieldset disabled={busy}>
                        <label htmlFor="edit-role">
                          Project role for {display(m)}
                        </label>
                        <div className="ws-links">
                          <select
                            autoFocus
                            id="edit-role"
                            name="role"
                            defaultValue={m.role}
                          >
                            <RoleOptions
                              guest={
                                directory.find((p) => p.userId === m.userId)
                                  ?.role === "GUEST"
                              }
                            />
                          </select>
                          <Button type="submit">Save role</Button>
                          <button
                            type="button"
                            className="ws-action"
                            onClick={cancel}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="ws-action"
                            onClick={() => setRemoving(true)}
                          >
                            Remove role
                          </button>
                        </div>
                      </fieldset>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No project roles have been assigned.</p>
      )}
    </section>
  );
}
