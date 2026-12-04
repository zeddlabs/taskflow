import request from "supertest";
import { randomUUID } from "node:crypto";
import { base, origin, pool, signedIn } from "./integration-fixture";
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session, author: Session, outsider: Session;
let wid: string, pid: string, tid: string;
const headers = (user: Session) => ({
  Origin: origin,
  Cookie: "access_token=" + user.access,
  "X-CSRF-Token": user.csrf,
});
const page = (
  kind: "comments" | "activities",
  user = owner,
  query: object = {},
  task = tid,
) =>
  request(base)
    .get("/api/v1/tasks/" + task + "/" + kind)
    .set(headers(user))
    .query(query);
const post = (content: string, user = author) =>
  request(base)
    .post("/api/v1/tasks/" + tid + "/comments")
    .set(headers(user))
    .send({ content });
const patch = (id: string, content: string, user = author) =>
  request(base)
    .patch("/api/v1/comments/" + id)
    .set(headers(user))
    .send({ content });
const del = (id: string, user = author) =>
  request(base)
    .delete("/api/v1/comments/" + id)
    .set(headers(user));
beforeAll(async () => {
  [owner, author, outsider] = await Promise.all([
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
      .send({ name: "Discussion", slug: "discussion-" + randomUUID() })
      .expect(201)
  ).body.id;
  pid = (
    await request(base)
      .post("/api/v1/workspaces/" + wid + "/projects")
      .set(headers(owner))
      .send({ name: "Private", key: "OPS", visibility: "PRIVATE" })
      .expect(201)
  ).body.id;
  tid = (
    await request(base)
      .post("/api/v1/projects/" + pid + "/tasks")
      .set(headers(owner))
      .send({ title: "Review" })
      .expect(201)
  ).body.id;
  await pool.query(
    'INSERT INTO workspace_members (id,"workspaceId","userId",role) VALUES ($1,$2,$3,$4)',
    [randomUUID(), wid, author.profile.id, "MEMBER"],
  );
  await pool.query(
    'INSERT INTO project_members (id,"workspaceId","projectId","userId",role) VALUES ($1,$2,$3,$4,$5)',
    [randomUUID(), wid, pid, author.profile.id, "CONTRIBUTOR"],
  );
});
afterEach(async () => {
  await pool.query("DELETE FROM workspaces WHERE id=$1", [wid]);
});
test("comment lifecycle preserves plain text, task version and private audit metadata", async () => {
  const content = "<strong onclick='example()'>Review</strong>";
  await post("  ").expect(400);
  await post("test").unset("X-CSRF-Token").expect(403);
  const created = await post(content).expect(201);
  expect(created.type).toBe("application/json");
  expect(created.body).toMatchObject({
    authorId: author.profile.id,
    taskId: tid,
    content,
    editedAt: null,
  });
  const id = created.body.id;
  await patch(id, "wrong", owner).expect(403);
  await del(id, owner).expect(403);
  const edited = await patch(id, "revised private text").expect(200);
  expect(edited.body.editedAt).toEqual(expect.any(String));
  expect((await page("comments").expect(200)).body.data).toEqual([edited.body]);
  const deletes = await Promise.all([del(id), del(id)]);
  expect(deletes.map((r) => r.status).sort()).toEqual([204, 404]);
  await patch(id, "hidden").expect(404);
  expect((await page("comments").expect(200)).body.data).toEqual([]);
  const events = (await page("activities").expect(200)).body.data;
  expect(events.map((r: { action: string }) => r.action)).toEqual([
    "CREATED",
    "COMMENT_CREATED",
    "COMMENT_EDITED",
    "COMMENT_DELETED",
  ]);
  for (const event of events.slice(1))
    expect(event.change).toEqual({ commentId: id });
  const audit = await pool.query(
    'SELECT action,details FROM audit_logs WHERE "targetId"=$1 ORDER BY "createdAt",id',
    [id],
  );
  expect(audit.rows).toEqual(
    ["COMMENT_EDITED", "COMMENT_DELETED"].map((action) => ({
      action,
      details: { taskId: tid },
    })),
  );
  expect(
    (await pool.query("SELECT version FROM tasks WHERE id=$1", [tid])).rows[0]
      .version,
  ).toBe(1);
});
test("chronological feeds bind cursors to task, feed and reader and handle timestamp ties", async () => {
  const comments = await Promise.all([
    post("first").expect(201),
    post("second").expect(201),
    post("third").expect(201),
  ]);
  await pool.query(
    'UPDATE task_comments SET "createdAt"=$1 WHERE "taskId"=$2',
    ["2026-12-01", tid],
  );
  await pool.query(
    'UPDATE task_activities SET "createdAt"=$1 WHERE "taskId"=$2',
    ["2026-12-01", tid],
  );
  const other = (
    await request(base)
      .post("/api/v1/projects/" + pid + "/tasks")
      .set(headers(owner))
      .send({ title: "Other" })
      .expect(201)
  ).body.id;
  for (const kind of ["comments", "activities"] as const) {
    const expected = (await page(kind).expect(200)).body.data
      .map((row: { id: string }) => row.id)
      .sort();
    const first = (await page(kind, owner, { limit: 2 }).expect(200)).body;
    expect(first.data.map((r: { id: string }) => r.id)).toEqual(
      expected.slice(0, 2),
    );
    const cursor = first.pageInfo.nextCursor;
    await page(kind, owner, { cursor: cursor + "x" }).expect(400);
    await page(kind, author, { cursor }).expect(400);
    await page(kind, owner, { cursor }, other).expect(400);
    await page(kind === "comments" ? "activities" : "comments", owner, {
      cursor,
    }).expect(400);
    const last = (await page(kind, owner, { limit: 2, cursor }).expect(200))
      .body;
    expect(last.data.map((r: { id: string }) => r.id)).toEqual(
      expected.slice(2),
    );
    expect(last.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });
  }
  expect(comments).toHaveLength(3);
});
test("viewer, outsider, revoked membership and archived task enforce current access", async () => {
  const id = (await post("Review").expect(201)).body.id;
  for (const kind of ["activities", "comments"] as const) {
    await request(base)
      .get("/api/v1/tasks/" + tid + "/" + kind)
      .expect(401);
    await page(kind, outsider).expect(404);
  }
  await patch(id, "other", outsider).expect(404);
  await del(id, outsider).expect(404);
  await pool.query(
    'UPDATE project_members SET role=$1 WHERE "userId"=$2 AND "projectId"=$3',
    ["VIEWER", author.profile.id, pid],
  );
  await page("comments", author).expect(200);
  await post("read only").expect(403);
  await patch(id, "readonly").expect(403);
  await del(id).expect(403);
  await pool.query(
    'DELETE FROM workspace_members WHERE "workspaceId"=$1 AND "userId"=$2',
    [wid, author.profile.id],
  );
  await page("activities", author).expect(404);
  await page("comments", author).expect(404);
  await patch(id, "removed").expect(404);
  await pool.query('UPDATE tasks SET "archivedAt"=now() WHERE id=$1', [tid]);
  await post("archived", owner).expect(409);
  await pool.query('UPDATE tasks SET "deletedAt"=now() WHERE id=$1', [tid]);
  await page("activities").expect(404);
  await page("comments").expect(404);
  await del(id, owner).expect(404);
});
test("database rejects a comment linked to a task in another workspace", async () => {
  const other = (
    await request(base)
      .post("/api/v1/workspaces")
      .set(headers(outsider))
      .send({ name: "Other", slug: "other-" + randomUUID() })
      .expect(201)
  ).body.id;
  try {
    await expect(
      pool.query(
        'INSERT INTO task_comments (id,"workspaceId","taskId","authorId",content,"updatedAt") VALUES ($1,$2,$3,$4,$5,now())',
        [randomUUID(), other, tid, outsider.profile.id, "Cross-workspace"],
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "task_comments_workspaceId_taskId_fkey",
    });
  } finally {
    await pool.query("DELETE FROM workspaces WHERE id=$1", [other]);
  }
});

test("audit failure rolls back comment mutation and activity", async () => {
  const id = (await post("Original").expect(201)).body.id;
  if (!/^[a-z0-9]+$/.test(id))
    throw new Error("Unexpected generated comment ID");
  const constraint = "test_comment_" + randomUUID().replaceAll("-", "");
  await pool.query(
    "ALTER TABLE audit_logs ADD CONSTRAINT " +
      constraint +
      ' CHECK ("targetId" <> \'' +
      id +
      "')",
  );
  try {
    await patch(id, "Revised").expect(500);
    await del(id).expect(500);
    expect((await page("comments").expect(200)).body.data[0]).toMatchObject({
      content: "Original",
      editedAt: null,
    });
    expect((await page("activities").expect(200)).body.data).toHaveLength(2);
  } finally {
    await pool.query("ALTER TABLE audit_logs DROP CONSTRAINT " + constraint);
  }
});
