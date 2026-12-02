import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { register, mail, token } from "./invitation-fixture";
import { expectControlContrast } from "./contrast";

async function workspace(page: Page, name: string, slug: string) {
  await page.getByRole("link", { name: "Create workspace" }).click();
  await page.getByLabel("Workspace name").fill(name);
  await page.getByLabel("Workspace address").fill(slug);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}
test("private project lifecycle respects the active workspace and revoked access", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
  const nonce = randomUUID().slice(0, 8);
  const slug = "studio-" + nonce,
    other = "ops-" + nonce;
  const email = "designer." + nonce + "@example.invalid";
  const title = "September field study";
  await page.goto("/register");
  await register(page, "Morgan Ellis", "owner." + nonce + "@example.invalid");
  await workspace(page, "Studio", slug);
  await page.getByRole("link", { name: "Members", exact: true }).click();
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  const invitation = token(await mail(email, true));
  await page.goto("/w/" + slug);
  const opener = page.getByRole("button", {
    name: "Create project",
    exact: true,
  });
  await opener.press("Enter");
  await expect(page.getByLabel("Project name")).toBeFocused();
  await page.getByLabel("Project name").fill(title);
  await page.getByLabel("Project key").fill("FIELD");
  await page.getByLabel("Visibility").selectOption("PRIVATE");
  await page
    .getByLabel("Description")
    .fill(
      "Coordinate research visits and share findings with the design team.",
    );
  await opener.click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const url = page.url();
  await expect(
    page
      .getByRole("region", { name: "Workflow statuses" })
      .getByRole("listitem"),
  ).toHaveText(["Backlog", "To Do", "In Progress", "Done"]);
  await page.getByRole("button", { name: "Edit project settings" }).click();
  await page.getByLabel("Due date").fill("2027-09-30");
  const saved = page.waitForRequest(
    (r) =>
      r.method() === "PATCH" &&
      new URL(r.url()).pathname.startsWith("/api/v1/projects/"),
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await saved).postDataJSON()).toEqual({ dueDate: "2027-09-30" });
  await expect(page.getByText("Project settings saved.")).toBeVisible();
  await expect(page.getByText("2027-09-30")).toBeVisible();
  const second = await browser.newContext({ baseURL: new URL(url).origin });
  try {
    const guest = await second.newPage();
    await guest.goto("/register");
    await register(guest, "Riley Chen", email);
    await expect(
      guest.getByRole("heading", { name: "Overview", exact: true }),
    ).toBeVisible();
    await guest.goto(url);
    await expect(
      guest.getByRole("heading", { name: "Workspace unavailable" }),
    ).toBeVisible();
    await expect(guest.getByText(title)).toHaveCount(0);
    await guest.goto("/app/account");
    await guest.getByRole("button", { name: "Send verification code" }).click();
    await guest
      .getByLabel("Verification code")
      .fill((await mail(email)).trim());
    await guest.getByRole("button", { name: "Verify email" }).click();
    await guest.getByLabel("Invitation token").fill(invitation);
    await guest.getByRole("button", { name: "Join workspace" }).click();
    await expect(
      guest.getByRole("heading", { name: "Studio", exact: true }),
    ).toBeVisible();
    await expect(
      guest.getByText("You have no visible projects in this workspace."),
    ).toBeVisible();
    await guest.goto(url);
    await expect(
      guest.getByRole("heading", { name: "Project unavailable" }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Add member" }).click();
    await page
      .getByRole("button", { name: "Cancel", exact: true })
      .press("Enter");
    await expect(
      page.getByRole("button", { name: "Add member" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await page
      .getByLabel("Workspace member", { exact: true })
      .selectOption({ label: "Riley Chen" });
    await page.getByRole("button", { name: "Grant access" }).click();
    await expect(page.getByText("Access granted to Riley Chen.")).toBeVisible();
    await guest.reload();
    await expect(guest.getByRole("heading", { name: title })).toBeVisible();
    await expect(
      guest.getByRole("button", { name: "Edit project settings" }),
    ).toHaveCount(0);
    const edit = page.getByRole("button", {
      name: "Edit access for Riley Chen",
    });
    await edit.click();
    await page
      .getByLabel("Project role for Riley Chen")
      .selectOption("CONTRIBUTOR");
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.getByText("Role updated for Riley Chen.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Contributor", { exact: true })).toBeVisible();
    for (const width of [1360, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: "instant" });
        await new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        );
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath("project-" + width + ".png"),
        fullPage: true,
      });
    }
    await edit.press("Enter");
    const role = page.getByLabel("Project role for Riley Chen");
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expectControlContrast(
        role,
        page.locator(".team-edit"),
        "borderTopColor",
      );
      await expectControlContrast(
        role,
        page.locator(".team-edit"),
        "outlineColor",
      );
    }
    await page.getByRole("button", { name: "Remove role" }).click();
    await expect(
      page.getByRole("button", { name: "Keep member" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(edit).toBeFocused();
    await edit.press("Enter");
    await page.getByRole("button", { name: "Remove role" }).click();
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await expect(page.getByText("Project role removed.")).toBeVisible();
    await guest.reload();
    await expect(
      guest.getByRole("heading", { name: "Project unavailable" }),
    ).toBeVisible();
    await expect(guest.getByText(title)).toHaveCount(0);
  } finally {
    await second.close();
  }
  await page.getByRole("link", { name: "Projects in Studio" }).click();
  await workspace(page, "Operations", other);
  await expect(
    page.getByText("Create the first project", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await page.goto(url.replace("/w/" + slug + "/", "/w/" + other + "/"));
  await expect(
    page.getByRole("heading", { name: "Project unavailable" }),
  ).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  await page.goto("/w/" + other);
  await page.getByLabel("Switch workspace").selectOption(slug);
  await page.getByRole("button", { name: "Switch", exact: true }).click();
  const directoryLink = page.getByRole("link", { name: new RegExp(title) });
  await expect(directoryLink).toBeVisible();
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.screenshot({
    path: info.outputPath("workspace-projects.png"),
    fullPage: true,
  });
  await directoryLink.click();
  await page.getByRole("button", { name: "Edit project settings" }).click();
  await page
    .getByRole("button", { name: "Archive project", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Keep project" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(page.getByText("Project archived.")).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(
    0,
  );
  await page.goto(url);
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit project settings" }),
  ).toHaveCount(0);
});
