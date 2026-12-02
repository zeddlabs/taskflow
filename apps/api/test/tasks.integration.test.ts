import request from "supertest";
import { randomUUID } from "node:crypto";
import { base, origin, pool, signedIn } from "./integration-fixture";
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session, member: Session, outsider: Session;
let wid: string, pid: string, other: string;
function headers(user: Session) {
  return {
    Origin: origin,
    Cookie: "access_token=" + user.access,
    "X-CSRF-Token": user.csrf,
  };
}
const create = (user: Session, body: object = {}, project = pid) =>
  request(base)
    .post("/api/v1/projects/" + project + "/tasks")
    .set(headers(user))
    .send({ title: "Review brief", ...body });
const read = (user: Session, id: string) =>
  request(base)
    .get("/api/v1/tasks/" + id)
    .set(headers(user));
beforeAll(async () => {
  [owner, member, outsider] = await Promise.all([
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
      .send({ name: "Studio", slug: "studio-" + randomUUID() })
      .expect(201)
  ).body.id;
  await pool.query(
    'INSERT INTO workspace_members (id,"workspaceId","userId",role) VALUES ($1,$2,$3,$4)',
    [randomUUID(), wid, member.profile.id, "ADMIN"],
  );
  async function project(key: string, visibility: string) {
    return (
      await request(base)
        .post("/api/v1/workspaces/" + wid + "/projects")
        .set(headers(owner))
        .send({ name: key, key, visibility })
        .expect(201)
    ).body.id as string;
  }
  pid = await project("OPS", "PRIVATE");
  other = await project("WEB", "WORKSPACE");
});
afterEach(async () => {
  await pool.query("DELETE FROM workspaces WHERE id=$1", [wid]);
});
test("parallel creates return committed keys, versions and exactly one safe creation event each", async () => {
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => create(owner).expect(201)),
  );
  expect(responses.map((r) => r.body.number).sort((a, b) => a - b)).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  const status = (
    await pool.query(
      "SELECT id FROM project_statuses WHERE \"projectId\"=$1 AND category='BACKLOG'",
      [pid],
    )
  ).rows[0].id;
  for (const r of responses) {
    expect(r.body).toMatchObject({
      workspaceId: wid,
      projectId: pid,
      key: "OPS-" + r.body.number,
      reporterId: owner.profile.id,
      statusId: status,
      version: 1,
      priority: "MEDIUM",
      assigneeId: null,
      completedAt: null,
    });
    expect(r.headers.etag).toBe('"1"');
    expect(r.headers.location).toBe("/api/v1/tasks/" + r.body.id);
    const result = await read(owner, r.body.id).expect(200);
    expect(result.headers.etag).toBe('"1"');
    expect(result.body).toEqual(r.body);
  }
  const events = await pool.query(
    'SELECT action,change,"actorId","taskId" FROM task_activities WHERE "workspaceId"=$1',
    [wid],
  );
  expect(events.rows.map((r) => r.taskId).sort()).toEqual(
    responses.map((r) => r.body.id).sort(),
  );
  for (const row of events.rows)
    expect(row).toMatchObject({
      action: "CREATED",
      change: {},
      actorId: owner.profile.id,
    });
});
test("private access, explicit grants, removal and archived writes follow current policy", async () => {
  const id = (await create(owner).expect(201)).body.id;
  await request(base)
    .get("/api/v1/tasks/" + id)
    .expect(401);
  await request(base)
    .post("/api/v1/projects/" + pid + "/tasks")
    .set("Origin", origin)
    .send({ title: "x" })
    .expect(401);
  await request(base)
    .post("/api/v1/projects/" + pid + "/tasks")
    .set(headers(owner))
    .unset("X-CSRF-Token")
    .send({ title: "x" })
    .expect(403);
  await create(member).expect(404);
  await create(outsider).expect(404);
  await read(member, id).expect(404);
  await read(outsider, id).expect(404);
  await create(owner, { assigneeId: member.profile.id }).expect(400);
  await pool.query(
    'UPDATE workspace_members SET role=\'GUEST\' WHERE "workspaceId"=$1 AND "userId"=$2',
    [wid, member.profile.id],
  );
  await pool.query(
    'INSERT INTO project_members (id,"workspaceId","projectId","userId",role) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), wid, pid, member.profile.id, "VIEWER"],
  );
  await read(member, id).expect(200);
  await create(member).expect(403);
  await pool.query(
    'UPDATE project_members SET role=\'CONTRIBUTOR\' WHERE "projectId"=$1 AND "userId"=$2',
    [pid, member.profile.id],
  );
  await create(member, { assigneeId: member.profile.id }).expect(201);
  await pool.query(
    'DELETE FROM workspace_members WHERE "workspaceId"=$1 AND "userId"=$2',
    [wid, member.profile.id],
  );
  await read(member, id).expect(404);
  await create(member).expect(404);
  await create(owner, { assigneeId: member.profile.id }).expect(400);
  await pool.query('UPDATE projects SET "archivedAt"=now() WHERE id=$1', [pid]);
  await create(owner).expect(409);
  await read(owner, id).expect(200);
});
test("creation validates user fields, assignment, dates and same-project status", async () => {
  const foreign = (
    await pool.query('SELECT id FROM project_statuses WHERE "projectId"=$1', [
      other,
    ])
  ).rows[0].id;
  for (const invalid of [
    { reporterId: outsider.profile.id },
    { version: 99 },
    { statusId: foreign },
    { assigneeId: outsider.profile.id },
    { priority: "NOW" },
    { title: " " },
    { startDate: "2026-12-03", dueDate: "2026-12-01" },
  ])
    await create(owner, invalid).expect(400);
  const done = (
    await pool.query(
      "SELECT id FROM project_statuses WHERE \"projectId\"=$1 AND category='DONE'",
      [other],
    )
  ).rows[0].id;
  const task = (
    await create(
      member,
      {
        statusId: done,
        assigneeId: owner.profile.id,
        priority: "HIGH",
        dueDate: "2027-01-02T12:00:00.000Z",
      },
      other,
    ).expect(201)
  ).body;
  expect(task).toMatchObject({
    key: "WEB-1",
    statusId: done,
    priority: "HIGH",
    assigneeId: owner.profile.id,
    dueDate: "2027-01-02T12:00:00.000Z",
  });
  expect(task.completedAt).toEqual(expect.any(String));
});
test("a rejected creation event rolls back both the task and its project counter", async () => {
  // A disposable-database fault confined to this test workspace.
  const constraint = "test_activity_" + randomUUID().replaceAll("-", "");
  if (!/^[a-z0-9]+$/.test(wid))
    throw new Error("Unexpected generated workspace ID");
  await pool.query(
    "ALTER TABLE task_activities ADD CONSTRAINT " +
      constraint +
      ' CHECK ("workspaceId" <> \'' +
      wid +
      "')",
  );
  try {
    await create(owner).expect(500);
    expect(
      (
        await pool.query('SELECT "nextTaskNumber" FROM projects WHERE id=$1', [
          pid,
        ])
      ).rows[0].nextTaskNumber,
    ).toBe(1);
    expect(
      (await pool.query('SELECT id FROM tasks WHERE "workspaceId"=$1', [wid]))
        .rows,
    ).toHaveLength(0);
  } finally {
    await pool.query(
      "ALTER TABLE task_activities DROP CONSTRAINT " + constraint,
    );
  }
  expect((await create(owner).expect(201)).body.number).toBe(1);
});
