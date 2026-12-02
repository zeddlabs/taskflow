import { expect, type Page } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";

export async function register(page: Page, name: string, email: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
}
export async function mail(email: string, invitation = false) {
  const filename = join(
    process.env.TASKFLOW_TEST_MAILBOX!,
    (invitation ? "invite-" : "") +
      createHash("sha256").update(email).digest("hex"),
  );
  await expect
    .poll(async () =>
      readFile(filename, "utf8").then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
  const text = await readFile(filename, "utf8");
  await unlink(filename);
  return text;
}
export function token(message: string) {
  const value = /Invitation token: ([A-Za-z0-9_-]{43})/.exec(message)?.[1];
  if (!value) throw new Error("Expected a token in the test mailbox");
  return value;
}
