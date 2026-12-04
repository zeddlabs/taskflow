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
const list = (user: Session, query: object = {}, project = pid) =>
  request(base)
    .get("/api/v1/projects/" + project + "/tasks")
    .set(headers(user))
    .query(query);

test("list keysets survive a hidden boundary and preserve ties in both directions", async () => {
  const status = (
    await pool.query(
      'SELECT id FROM project_statuses WHERE "projectId"=$1 LIMIT 1',
      [pid],
    )
  ).rows[0].id;
  const prefix = randomUUID();
  await pool.query(
    'INSERT INTO tasks (id,"workspaceId","projectId","statusId",number,title,"reporterId","updatedAt") SELECT $1::text || n,$2,$3,$4,n,\'Review\', $5, TIMESTAMP \'2026-12-01\' FROM generate_series(1,4) AS n',
    [prefix, wid, pid, status, owner.profile.id],
  );
  for (const sort of [
    "updatedAt_desc",
    "updatedAt_asc",
    "number_desc",
    "number_asc",
  ]) {
    const a = await list(owner, { limit: 2, sort }).expect(200);
    expect(a.body.pageInfo.hasNextPage).toBe(true);
    const b = await list(owner, {
      limit: 2,
      sort,
      cursor: a.body.pageInfo.nextCursor,
    }).expect(200);
    expect(b.body.pageInfo).toEqual({ nextCursor: null, hasNextPage: false });
    expect([...a.body.data, ...b.body.data].map((t) => t.number)).toEqual(
      sort.endsWith("asc") ? [1, 2, 3, 4] : [4, 3, 2, 1],
    );
  }
  const first = await list(owner, { limit: 2 }).expect(200);
  const cursor = first.body.pageInfo.nextCursor;
  await pool.query('UPDATE tasks SET "archivedAt"=now() WHERE id=$1', [
    first.body.data[1].id,
  ]);
  const second = await list(owner, { cursor }).expect(200);
  expect(second.body.data.map((t: { number: number }) => t.number)).toEqual([
    2, 1,
  ]);
  for (const query of [
    { limit: 101 },
    { limit: 0 },
    { sort: "title" },
    { q: "" },
    { priority: "unknown" },
    { dueFrom: "invalid" },
    { dueFrom: "2027-01-01T00:00:00Z", dueTo: "2026-01-01T00:00:00Z" },
    { unknown: "field" },
    { cursor: cursor + "z" },
    { cursor, q: "Review" },
    { cursor, sort: "updatedAt_asc" },
  ])
    await list(owner, query).expect(400);
  await list(owner, { cursor }, other).expect(400);
});
test("search and combined filters return only matching active tasks in the requested project", async () => {
  const date = "2027-01-01T12:00:00.000Z";
  const task = (
    await create(owner, {
      title: "Check 100%_coverage",
      priority: "HIGH",
      dueDate: date,
      assigneeId: owner.profile.id,
    }).expect(201)
  ).body;
  await create(owner, { title: "Check 100xxcoverage" }).expect(201);
  await create(owner, { title: "Check 100%_coverage" }, other).expect(201);
  const hidden = (
    await create(owner, { title: "Check 100%_coverage" }).expect(201)
  ).body;
  await pool.query('UPDATE tasks SET "deletedAt"=now() WHERE id=$1', [
    hidden.id,
  ]);
  for (const query of [
    { q: "ops-1" },
    { q: "%_" },
    {
      q: "cHeCk",
      statusId: task.statusId,
      assigneeId: owner.profile.id,
      priority: "HIGH",
      dueFrom: date,
      dueTo: date,
    },
  ]) {
    const result = await list(owner, query).expect(200);
    expect(result.body.data).toHaveLength(1);
    expect(result.body.data[0]).toMatchObject({
      id: task.id,
      key: "OPS-1",
      version: 1,
    });
  }
  for (const query of [
    { q: "WEB-1" },
    { q: "OPS-10" },
    { priority: "LOW" },
    { assigneeId: outsider.profile.id },
    { dueTo: "2027-01-01T00:00:00Z" },
  ]) {
    expect((await list(owner, query).expect(200)).body).toEqual({
      data: [],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
  }
});
test("task collection rechecks private and cross-tenant access on every page", async () => {
  await request(base)
    .get("/api/v1/projects/" + pid + "/tasks")
    .expect(401);
  await list(outsider).expect(404);
  await list(member).expect(404);
  await pool.query(
    'INSERT INTO project_members (id,"workspaceId","projectId","userId",role) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), wid, pid, member.profile.id, "VIEWER"],
  );
  await create(owner).expect(201);
  await create(owner).expect(201);
  const cursor = (await list(member, { limit: 1 }).expect(200)).body.pageInfo
    .nextCursor;
  await list(owner, { cursor }).expect(400);
  await pool.query(
    'DELETE FROM workspace_members WHERE "workspaceId"=$1 AND "userId"=$2',
    [wid, member.profile.id],
  );
  await list(member, { cursor }).expect(404);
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
