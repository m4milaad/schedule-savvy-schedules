const { launch } = require("./browser_target.cjs");
const { TOTP } = require("otpauth");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const { admin } = JSON.parse(fs.readFileSync("campus-accounts.local", "utf8"));
const project = process.env.QA_ADMIN_PROJECT;
if (!/^acadex-admin-drill-[a-f0-9]{10}$/.test(project))
  throw Error("Use admin_drill.py");
const base = process.env.CAMPUS_QA === "1" ? "http://127.0.0.1:18080/" : "http://127.0.0.1:8193/";
let stage = "login";
async function main() {
  const browser = await launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1500, height: 1024 },
    });
    page.setDefaultTimeout(10000);
    await page
      .context()
      .route("**/*", (r) =>
        r.request().url().startsWith(base) ? r.continue() : r.abort(),
      );
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    page.on("dialog", (dialog) =>
      dialog.type() === "prompt" && page.url().startsWith(base)
        ? dialog.accept(new TOTP({ secret: admin.authenticator }).generate())
        : dialog.dismiss(),
    );
    page.on("response", (r) => {
      if (r.status() >= 400 && r.url().includes("/portal/"))
        console.log(stage, new URL(r.url()).pathname, r.status());
    });
    await page.goto(base);
    await page.fill("#signin-email", admin.email);
    await page.fill("#signin-password", admin.password);
    await page.press("#signin-password", "Enter");
    await page.waitForURL("**/admin-dashboard");
    await button("Essential only").click();
    stage = "datesheet generation";
    await button("Datesheet generator").click();
    await page.waitForTimeout(900);
    await button("With Students").click();
    for (const [label, day] of [
      ["Pick start date", "3"],
      ["Pick end date", "25"],
    ]) {
      stage = label;
      await page
        .getByText(
          label === "Pick start date" ? "Exam Start Date" : "Exam End Date",
          { exact: true },
        )
        .locator("..")
        .getByRole("button")
        .click();
      await page
        .getByRole("button", { name: /next month/i })
        .first()
        .click();
      await page
        .getByRole("grid")
        .getByText(day, { exact: true })
        .first()
        .click();
      await page.keyboard.press("Escape");
      await page.getByRole("grid").first().waitFor({ state: "hidden" });
    }
    stage = "generate";
    await button("Generate New Schedule").click();
    await page
      .getByText("Generated Date Sheet", { exact: true })
      .first()
      .waitFor();
    stage = "save datesheet";
    const [schedule] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith("/portal/rpc/") &&
          r.request().postDataJSON().method === "save_datesheet",
      ),
      button("Save").click(),
    ]);
    if (!schedule.ok()) throw Error("Save");
    console.log("Generated and saved datesheet");
    stage = "create department admin";
    await button("Administrators").click();
    await button("Add User").click();
    const dialog = page.getByRole("dialog");
    const email = "qa-review@example.invalid";
    await dialog.getByPlaceholder("Enter full name").fill("Synthetic Reviewer");
    await dialog.getByPlaceholder("user@example.com").fill(email);
    await dialog
      .getByPlaceholder("Create a strong password")
      .fill(randomUUID() + "Aa8!");
    await dialog.getByText("Select department", { exact: true }).click();
    await page.getByRole("option", { name: "Computer Science" }).click();
    const [registered] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/portal/register/")),
      button("Create User").click(),
    ]);
    if (!registered.ok()) throw Error("Register");
    stage = "verify new administrator";
    const url = execFileSync(
      "docker",
      [
        "exec",
        project + "-worker-1",
        "python",
        "manage.py",
        "shell",
        "-c",
        `
from identity.tasks import flush_mail
import json
from urllib.request import urlopen
flush_mail()
def get(path):
    return json.load(urlopen("http://mailpit:8025/api/v1/"+path,timeout=5))
item=next(row for row in get("messages")["messages"] if row["To"][0]["Address"]=="qa-review@example.invalid")
print(get("message/"+item["ID"])["Text"].strip())`,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    )
      .trim()
      .split("\n")
      .pop();
    if (!/^http:\/\/127\.0\.0\.1:(8093|8080)\/email-verified#/.test(url)) throw Error();
    const verify = await browser.newPage();
    await verify.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    const [res] = await Promise.all([
      verify.waitForResponse((r) => r.url().endsWith("/auth/verify/")),
      verify.goto(base + "email-verified#" + url.split("#")[1]),
    ]);
    if (!res.ok()) throw Error();
    await verify.close();
    const row = page.getByRole("row").filter({ hasText: email });
    for (const name of ["Approve", "Revoke"]) {
      stage = name;
      await row.getByRole("button", { name, exact: true }).click();
      await row
        .getByRole("button", {
          name: name === "Approve" ? "Revoke" : "Approve",
          exact: true,
        })
        .waitFor();
    }
    stage = "remove";
    await row.getByRole("button", { name: "Remove user" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await row.waitFor({ state: "hidden" });
    console.log(
      "Admin creation, verification, approval, revocation and removal confirmed",
    );
    stage = "audit";
    await button("Audit log").click();
    await button("Refresh").click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Export All/ }).click(),
    ]);
    if (fs.statSync(await file.path()).size < 50) throw Error();
    console.log("Audit log refreshed and exported");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(
    stage,
    e.name,
    e.message.split("\n").slice(0, 3).join(" ").slice(0, 190),
  );
  process.exitCode = 1;
});
