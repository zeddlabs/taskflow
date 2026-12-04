import request from "supertest";
import { randomUUID } from "node:crypto";
import { base, origin, pool, signedIn } from "./integration-fixture";
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session, admin: Session, outsider: Session;
let wid: string, pid: string, id: string, backlog: string;
const headers = (user: Session) => ({
  Origin: origin,
  Cookie: "access_token=" + user.access,
  "X-CSRF-Token": user.csrf,
});
const patch = (body: object, version = 1, user = owner) =>
  request(base)
    .patch("/api/v1/tasks/" + id)
    .set(headers(user))
    .set("If-Match", '"' + version + '"')
    .send(body);
const remove = (version = 1, user = owner) =>
  request(base)
    .delete("/api/v1/tasks/" + id)
    .set(headers(user))
    .set("If-Match", '"' + version + '"');
beforeAll(async () => {
  [owner, admin, outsider] = await Promise.all([
    signedIn(),
    signedIn(),
    signedIn(),
  ]);
});
beforeEach(async () => {
  wid = (
    await request(base)
      .post("/api/v1/workspaces")
      .set(headers(owner))
      .send({ name: "Mutation tests", slug: "tasks-" + randomUUID() })
      .expect(201)
  ).body.id;
  pid = (
    await request(base)
      .post("/api/v1/workspaces/" + wid + "/projects")
      .set(headers(owner))
      .send({ name: "Private project", key: "OPS", visibility: "PRIVATE" })
      .expect(201)
  ).body.id;
  const created = await request(base)
    .post("/api/v1/projects/" + pid + "/tasks")
    .set(headers(owner))
    .send({ title: "Review", startDate: "2027-01-01" })
    .expect(201);
  id = created.body.id;
  backlog = created.body.statusId;
});
afterEach(async () => {
  await pool.query("DELETE FROM workspaces WHERE id=$1", [wid]);
});
test("concurrent edits commit one version and one redacted activity; deletion is conditional", async () => {
  await patch({ title: "New" }).unset("If-Match").expect(428);
  await remove().unset("If-Match").expect(428);
  await patch({ title: "New" }).set("If-Match", "*").expect(400);
  const results = await Promise.all([
    patch({ title: "Sensitive title" }),
    patch({ title: "Confidential title" }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 412]);
  expect(results.find((r) => r.status === 412)?.body.code).toBe(
    "TASK_VERSION_CONFLICT",
  );
  expect(results.find((r) => r.status === 200)?.headers.etag).toBe('"2"');
  await remove(1).expect(412);
  const deleted = await remove(2).expect(204);
  expect(deleted.headers.etag).toBe('"3"');
  await request(base)
    .get("/api/v1/tasks/" + id)
    .set(headers(owner))
    .expect(404);
  await patch({ title: "Hidden" }, 3).expect(404);
  expect(
    (
      await pool.query(
        'SELECT action,change FROM task_activities WHERE "taskId"=$1 ORDER BY "createdAt"',
        [id],
      )
    ).rows,
  ).toEqual([
    { action: "CREATED", change: {} },
    { action: "UPDATED", change: { changes: [{ field: "title" }] } },
    { action: "DELETED", change: {} },
  ]);
  expect(
    (
      await pool.query(
        'SELECT action,"actorId","requestId" FROM audit_logs WHERE "targetId"=$1',
        [id],
      )
    ).rows,
  ).toEqual([
    {
      action: "TASK_DELETED",
      actorId: owner.profile.id,
      requestId: deleted.headers["x-request-id"],
    },
  ]);
});
test("validates status, dates, assignment and completion transitions", async () => {
  const done = (
    await pool.query(
      "SELECT id FROM project_statuses WHERE \"projectId\"=$1 AND category='DONE'",
      [pid],
    )
  ).rows[0].id;
  for (const invalid of [
    {},
    { version: 2 },
    { title: null },
    { priority: null },
    { statusId: "missing" },
    { assigneeId: outsider.profile.id },
    { dueDate: "2026-12-30" },
  ])
    await patch(invalid).expect(400);
  const completed = await patch({
    statusId: done,
    assigneeId: owner.profile.id,
  }).expect(200);
  expect(completed.body.completedAt).toEqual(expect.any(String));
  const unchanged = await patch({ priority: "HIGH" }, 2).expect(200);
  expect(unchanged.body.completedAt).toBe(completed.body.completedAt);
  const opened = await patch(
    { statusId: backlog, assigneeId: null, startDate: null },
    3,
  ).expect(200);
  expect(opened.body).toMatchObject({
    completedAt: null,
    startDate: null,
    assigneeId: null,
    version: 4,
  });
});
test("scopes both writes and enforces project roles and archive state", async () => {
  await pool.query(
    'INSERT INTO workspace_members (id,"workspaceId","userId",role) VALUES ($1,$2,$3,$4)',
    [randomUUID(), wid, admin.profile.id, "ADMIN"],
  );
  for (const user of [admin, outsider]) {
    await patch({ title: "New" }, 1, user).expect(404);
    await remove(1, user).expect(404);
  }
  await pool.query(
    'INSERT INTO project_members (id,"workspaceId","projectId","userId",role) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), wid, pid, admin.profile.id, "VIEWER"],
  );
  await patch({ title: "New" }, 1, admin).expect(403);
  await pool.query(
    'UPDATE project_members SET role=$1 WHERE "projectId"=$2 AND "userId"=$3',
    ["CONTRIBUTOR", pid, admin.profile.id],
  );
  await remove(1, admin).expect(403);
  await patch({ title: "New" }, 1, admin).expect(200);
  await pool.query('UPDATE projects SET "archivedAt"=now() WHERE id=$1', [pid]);
  await patch({ title: "New" }, 2).expect(409);
  await remove(2).expect(409);
});
test("audit failure rolls back soft deletion, increment and activity", async () => {
  const constraint = "test_audit_" + randomUUID().replaceAll("-", "");
  if (!/^[a-z0-9]+$/.test(id)) throw new Error("Unexpected generated task ID");
  await pool.query(
    "ALTER TABLE audit_logs ADD CONSTRAINT " +
      constraint +
      ' CHECK ("targetId" <> \'' +
      id +
      "')",
  );
  try {
    await remove().expect(500);
    expect(
      (
        await pool.query('SELECT version,"deletedAt" FROM tasks WHERE id=$1', [
          id,
        ])
      ).rows,
    ).toEqual([{ version: 1, deletedAt: null }]);
    expect(
      (
        await pool.query(
          'SELECT action FROM task_activities WHERE "taskId"=$1',
          [id],
        )
      ).rows,
    ).toEqual([{ action: "CREATED" }]);
  } finally {
    await pool.query("ALTER TABLE audit_logs DROP CONSTRAINT " + constraint);
  }
});
