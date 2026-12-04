import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../dist/app.js";

test("the built API exposes process liveness under /api/v1", async (t) => {
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = "postgresql://127.0.0.1/taskflow_smoke";
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString("hex");
  process.env.CSRF_SECRET = randomBytes(32).toString("hex");
  process.env.WEB_ORIGIN = "https://web.example.invalid";
  const app = await createApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const response = await fetch(
    new URL("/api/v1/health/live", await app.getUrl()),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  const { paths, components } = await (
    await fetch(new URL("/api/v1/openapi.json", await app.getUrl()))
  ).json();
  assert.ok(paths["/api/v1/auth/register"].post.responses["201"]);
  assert.ok(paths["/api/v1/auth/login"].post.responses["200"]);
  const directory = paths["/api/v1/workspaces"].get;
  const patch = paths["/api/v1/workspaces/{wid}"].patch;
  const archive = paths["/api/v1/workspaces/{wid}/archive"].post;
  for (const operation of [patch, archive]) {
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(
      operation.parameters.some((p) => p.name === "X-CSRF-Token" && p.required),
    );
    assert.ok(operation.responses["403"]);
    assert.ok(operation.responses["404"]);
  }
  assert.ok(patch.responses["200"]);
  assert.ok(archive.responses["204"]);
  const memberPath = paths["/api/v1/workspaces/{wid}/members/{userId}"];
  const transfer = paths["/api/v1/workspaces/{wid}/transfer-ownership"].post;
  assert.ok(paths["/api/v1/workspaces/{wid}/members"].get.responses["200"]);
  for (const [operation, success] of [
    [memberPath.patch, "200"],
    [memberPath.delete, "204"],
    [transfer, "200"],
  ]) {
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(
      operation.parameters.some((p) => p.name === "X-CSRF-Token" && p.required),
    );
    assert.ok(operation.responses[success]);
    for (const code of ["401", "403", "404"])
      assert.equal(
        operation.responses[code].content["application/problem+json"].schema
          .$ref,
        "#/components/schemas/ProblemDetails",
      );
  }
  for (const [path, method, status, schema] of [
    ["/api/v1/tasks/{tid}/comments", "get", "200", "CommentPage"],
    ["/api/v1/tasks/{tid}/activities", "get", "200", "ActivityPage"],
    ["/api/v1/tasks/{tid}/comments", "post", "201", "TaskCommentView"],
    ["/api/v1/comments/{cid}", "patch", "200", "TaskCommentView"],
    ["/api/v1/comments/{cid}", "delete", "204", null],
  ]) {
    const operation = paths[path][method];
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(operation.responses["404"]);
    assert.ok(operation.responses[status]);
    if (schema)
      assert.equal(
        operation.responses[status].content["application/json"].schema.$ref,
        "#/components/schemas/" + schema,
      );
    if (method === "get")
      assert.deepEqual(
        operation.parameters
          .filter((p) => p.in === "query")
          .map((p) => p.name)
          .sort(),
        ["cursor", "limit"],
      );
    else
      assert.ok(
        operation.parameters.some(
          (p) => p.name === "X-CSRF-Token" && p.required,
        ),
      );
  }
  const taskList = paths["/api/v1/projects/{pid}/tasks"].get;
  assert.deepEqual(taskList.security, [{ cookie: [] }]);
  assert.equal(
    taskList.responses["200"].content["application/json"].schema.$ref,
    "#/components/schemas/TaskPage",
  );
  assert.deepEqual(
    taskList.parameters
      .filter((p) => p.in === "query")
      .map((p) => p.name)
      .sort(),
    [
      "assigneeId",
      "cursor",
      "dueFrom",
      "dueTo",
      "limit",
      "priority",
      "q",
      "sort",
      "statusId",
    ],
  );
  for (const code of ["400", "401", "404"])
    assert.ok(taskList.responses[code].content["application/problem+json"]);
  const createWorkspace = paths["/api/v1/workspaces"].post;
  assert.deepEqual(createWorkspace.security, [{ cookie: [] }]);
  assert.ok(
    createWorkspace.parameters.some(
      (p) => p.name === "X-CSRF-Token" && p.required,
    ),
  );
  assert.ok(createWorkspace.responses["201"].headers.Location);
  assert.ok(createWorkspace.responses["409"]);
  assert.deepEqual(directory.security, [{ cookie: [] }]);
  assert.ok(directory.responses["400"]);
  assert.ok(directory.responses["401"]);
  assert.equal(
    directory.responses["200"].content["application/json"].schema.$ref,
    "#/components/schemas/WorkspacePage",
  );
  assert.ok(paths["/api/v1/workspaces/{wid}"].get.responses["404"]);
  assert.deepEqual(paths["/api/v1/auth/me"].get.security, [{ cookie: [] }]);
  assert.equal(components.securitySchemes.cookie.name, "access_token");
  assert.equal(components.securitySchemes.refresh.name, "refresh_token");
  assert.equal(components.securitySchemes.logout.name, "logout_session");
  for (const action of ["request", "consume"]) {
    const operation = paths["/api/v1/auth/email-verification/" + action].post;
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(
      operation.parameters.some((p) => p.name === "X-CSRF-Token" && p.required),
    );
    for (const code of ["204", "401", "403", "429"])
      assert.ok(operation.responses[code]);
  }
  const invitations = paths["/api/v1/workspaces/{wid}/invitations"];
  const projects = paths["/api/v1/workspaces/{wid}/projects"];
  for (const operation of [
    projects.get,
    paths["/api/v1/projects/{pid}"].get,
    paths["/api/v1/projects/{pid}/statuses"].get,
    paths["/api/v1/projects/{pid}/members"].get,
  ]) {
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(operation.responses["200"]);
    assert.ok(operation.responses["404"].content["application/problem+json"]);
  }
  for (const [operation, success] of [
    [paths["/api/v1/projects/{pid}"].patch, "200"],
    [paths["/api/v1/projects/{pid}/archive"].post, "200"],
    [paths["/api/v1/projects/{pid}/members"].post, "201"],
    [paths["/api/v1/projects/{pid}/members/{userId}"].patch, "200"],
    [paths["/api/v1/projects/{pid}/members/{userId}"].delete, "204"],
  ]) {
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(
      operation.parameters.some((p) => p.name === "X-CSRF-Token" && p.required),
    );
    assert.ok(operation.responses[success]);
    for (const code of ["401", "403", "404", "409", "429"])
      assert.ok(operation.responses[code].content["application/problem+json"]);
  }
  assert.ok(projects.post.responses["201"].headers.Location);
  assert.ok(projects.post.responses["409"].content["application/problem+json"]);
  assert.ok(invitations.get.responses["200"]);
  for (const [operation, success] of [
    [invitations.post, "201"],
    [paths["/api/v1/workspaces/{wid}/invitations/{iid}/resend"].post, "200"],
    [paths["/api/v1/workspaces/{wid}/invitations/{iid}"].delete, "204"],
    [paths["/api/v1/invitations/accept"].post, "200"],
  ]) {
    assert.deepEqual(operation.security, [{ cookie: [] }]);
    assert.ok(
      operation.parameters.some((p) => p.name === "X-CSRF-Token" && p.required),
    );
    assert.ok(operation.responses[success]);
    assert.ok(operation.responses["409"].content["application/problem+json"]);
  }
  const bootstrap = paths["/api/v1/auth/refresh/csrf"].get;
  assert.ok(bootstrap.responses["204"].headers["X-CSRF-Token"]);
  for (const [path, code] of [
    ["refresh", "200"],
    ["logout", "204"],
  ]) {
    const operation = paths["/api/v1/auth/" + path].post;
    assert.ok(operation.responses[code]);
    assert.ok(
      operation.parameters.some(
        (header) => header.name === "X-CSRF-Token" && header.required,
      ),
    );
  }
});
