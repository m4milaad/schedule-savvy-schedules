// Local, synthetic users only. Does not log credentials, response bodies or form inputs.
const { launch, origin } = require("./browser_target.cjs");
const { TOTP } = require("otpauth");
const { readFileSync } = require("node:fs");
const accounts = JSON.parse(readFileSync("campus-accounts.local", "utf8"));
const vite = process.env.CAMPUS_VITE === "1";

const roles = {
  teacher: [
    "Notices",
    "Award Roll",
    "Attendance",
    "Assignments",
    "Resources",
    "ESE results",
    "Leave requests",
    "Apply for leave",
  ],
  student: [
    "Notices",
    "My courses",
    "Exams",
    "Marks",
    "ESE result",
    "Performance",
    "Resources",
    "Assignments",
    "Library",
    "Leave",
  ],
  department_admin: [
    "Overview",
    "Courses",
    "Teachers",
    "Students",
    "Leave requests",
    "Library requests",
    "Seating",
    "Venues",
  ],
  admin: [
    "Overview",
    "Schools",
    "Departments",
    "Courses",
    "Teachers",
    "Students",
    "Datesheet generator",
    "Seating",
    "Venues",
    "Sessions",
    "Holidays",
    "Administrators",
    "Audit log",
    "Assistant",
  ],
};
let stage = "startup";
async function main() {
  const browser = await launch();
  const failures = [];
  try {
    const seating = process.env.CAMPUS_SEATING === "1";
    for (const role of ["teacher", "department_admin", "student", "admin"]) {
      const tabs = roles[role];
      stage = role + " login";
      const page = await browser.newPage({
        viewport: { width: 1440, height: 950 },
      });
      page.setDefaultTimeout(vite ? 45000 : 12000);
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        if (url.hostname.endsWith(".supabase.co")) failures.push([stage, "unexpected Supabase request"]);
        return route.abort();
      });
      const account = accounts[role];
      const button = (name) =>
        page.getByRole("button", { name, exact: true }).first();
      page.on("pageerror", (e) => failures.push([stage, e.name]));
      page.on("response", (r) => {
        const path = new URL(r.url()).pathname;
        if (
          path.startsWith("/api/") &&
          r.status() >= 400 &&
          path !== "/api/v1/auth/login/"
        )
          failures.push([stage, path, r.status()]);
      });
      page.on("dialog", async (dialog) => {
        if (
          dialog.type() === "prompt" &&
          account.authenticator &&
          new URL(page.url()).origin === origin
        ) {
          await dialog.accept(
            new TOTP({ secret: account.authenticator }).generate(),
          );
        } else await dialog.dismiss();
      });
      await page.goto(origin + "/");
      await page.fill("#signin-email", account.email);
      await page.fill("#signin-password", account.password);
      await page.press("#signin-password", "Enter");
      await page.waitForURL(
        "**/" + (role.endsWith("admin") ? "admin" : role) + "-dashboard",
      );
      const cookies = await page.context().cookies(origin);
      if (!cookies.some(c => c.name === "acadex_v1_session" && c.httpOnly && c.sameSite === "Lax"))
        throw Error("Expected Django session cookie");
      await button("Essential only").click();
      for (const name of tabs) {
        stage = role + " / " + name;
        console.log(stage);
        await button(name).click();
        await page.waitForTimeout(350);
        if (
          process.env.CAMPUS_WRITE === "1" &&
          role === "admin" &&
          ["Schools", "Sessions", "Holidays"].includes(name)
        ) {
          const kind = name.slice(0, -1);
          const key = "QA " + kind + " " + Date.now();
          const dialog = page.getByRole("dialog");
          const row = page.getByRole("row").filter({ hasText: key });
          const field = dialog
            .locator("input:not([type=number]):not([type=date])")
            .first();
          const submit = async (control, op) => {
            stage = "admin " + name + " " + op;
            const [saved] = await Promise.all([
              page.waitForResponse((r) => {
                if (!r.url().endsWith("/portal/query/")) return false;
                const payload = r.request().postDataJSON();
                return (
                  payload.table === name.toLowerCase() && payload.op === op
                );
              }),
              control.click(),
            ]);
            if (!saved.ok()) throw Error("HTTP " + saved.status());
          };
          await button("Add " + kind).click();
          await field.fill(key);
          if (kind === "Holiday")
            await dialog.locator("input[type=date]").fill("2042-04-16");
          if (kind === "Session")
            await dialog.locator("input[type=number]").fill("2042");
          await submit(
            dialog.getByRole("button", { name: "Add " + kind, exact: true }),
            "insert",
          );
          await row.getByRole("button", { name: "Edit", exact: true }).click();
          await field.fill(key + " revised");
          await submit(
            dialog.getByRole("button", { name: "Update " + kind, exact: true }),
            "update",
          );
          const revised = row.filter({ hasText: key + " revised" });
          await revised
            .getByRole("button", { name: "Delete", exact: true })
            .click();
          const confirm = page
            .getByRole("alertdialog")
            .filter({ hasText: key + " revised" });
          await submit(
            confirm.getByRole("button", { name: "Delete", exact: true }),
            "delete",
          );
          await row.waitFor({ state: "hidden" });
          if (kind === "School") {
            stage = "school workbook";
            await button("Bulk Upload").click();
            const [template] = await Promise.all([
              page.waitForEvent("download"),
              button("Download Excel Template").click(),
            ]);
            const workbook = new (require("exceljs").Workbook)();
            await workbook.xlsx.readFile(await template.path());
            const sheet = workbook.worksheets[0];
            if (
              sheet.getCell("A1").text !== "school_name" ||
              sheet.rowCount !== 2
            )
              throw Error("Unexpected school template");
            const school = key + " bulk";
            sheet.getCell("A2").value = school;
            await page
              .locator("#file-upload")
              .setInputFiles({
                name: "school.xlsx",
                mimeType:
                  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
              });
            await submit(button("Upload"), "insert");
            await row
              .filter({ hasText: school })
              .getByRole("button", { name: "Delete", exact: true })
              .click();
            await submit(
              page
                .getByRole("alertdialog")
                .filter({ hasText: school })
                .getByRole("button", { name: "Delete", exact: true }),
              "delete",
            );
            await row.waitFor({ state: "hidden" });
            console.log("School workbook round trip confirmed");
          }
          console.log(name, "create, edit and remove synthetic row OK");
        }
        if (seating && role === "department_admin" && name === "Seating") {
          const picker = page.getByRole("combobox").first();
          await picker.click();
          const options = page.getByRole("option");
          await options.first().waitFor();
          if ((await options.count()) !== 1)
            throw Error("Requires one synthetic exam date");
          await options.first().click();
          await page.waitForTimeout(800);
          if (!(await button("Clear All").isVisible())) {
            stage = "generate synthetic seats";
            await button("Generate New").click();
            await button("Save Changes").waitFor();
            stage = "publish synthetic seats";
            const [saved] = await Promise.all([
              page.waitForResponse(
                (r) =>
                  r.url().endsWith("/portal/rpc/") &&
                  r.request().postDataJSON().method === "save_seating",
              ),
              button("Save Changes").click(),
            ]);
            if (!saved.ok()) throw Error("Save failed");
            console.log("Published synthetic seating");
          }
          await button("Clear All").waitFor();
        }
        if (seating && role === "student" && name === "Exams") {
          await page
            .getByText(/^Row [0-9]+, Col [0-9]+/)
            .first()
            .waitFor();
          console.log("Student exam seat rendered");
        }
        if (name === "Assistant") {
          const input = page.getByPlaceholder(/Ask about admissions/);
          await input.fill("How do I recover a forgotten password?");
          const [response] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith("/portal/chat/")),
            input.press("Enter"),
          ]);
          const body = await response.json();
          if (
            !["local_minilm", "local_minilm_qwen"].includes(body.mode) ||
            !body.answer.includes("recovery email")
          )
            throw Error(
              "Local model did not return password recovery guidance",
            );
          await page
            .getByText(/latest recovery email/)
            .first()
            .waitFor();
          console.log(role, body.mode, "grounded answer rendered");
        }
        if (
          role === "teacher" &&
          name === "Attendance" &&
          process.env.CAMPUS_WRITE === "1"
        ) {
          await page.getByRole("combobox").first().click();
          await page
            .getByRole("option")
            .filter({ hasText: "CS301" })
            .first()
            .click();
          await button("Save attendance").waitFor();
          await button("Mark All Present").click();
          const saved = page.waitForResponse((r) => {
            if (!r.url().endsWith("/portal/query/")) return false;
            const q = r.request().postDataJSON();
            return q.table === "attendance" && q.op !== "select";
          });
          const [response] = await Promise.all([
            saved,
            button("Save attendance").click(),
          ]);
          if (!response.ok())
            throw Error("Attendance HTTP " + response.status());
          console.log("Attendance saved");
        }
        if (
          role === "student" &&
          name === "My courses" &&
          process.env.CAMPUS_WRITE === "1"
        ) {
          const visible = await page.evaluate(async () => {
            const token = await (await fetch("/api/v1/auth/csrf/")).json();
            const result = await fetch("/api/v1/portal/query/", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-CSRFToken": token.csrf,
              },
              body: JSON.stringify({
                table: "attendance",
                op: "select",
                columns: "status,courses(course_code)",
                filters: [],
              }),
            });
            return (await result.json()).data.some(
              (r) =>
                r.courses.course_code === "CS301" && r.status === "present",
            );
          });
          if (!visible) throw Error("missing attendance");
          console.log("Student session confirmed attendance");
        }
      }
      const names = {student:"Samir Khan",teacher:"Amina Dar",department_admin:"Rehan Shah",admin:"Nadia Hassan"};
      stage = role + " personal profile";
      await page.locator("nav").getByRole("button",{name:names[role],exact:true}).click();
      const mfa=page.getByTestId("profile-mfa");
      await mfa.getByText(role.endsWith("admin") ? "MFA enabled" : "MFA not enabled",{exact:true}).waitFor();
      await mfa.getByRole("button",{name:role.endsWith("admin")?"Generate new recovery codes":"Set up authenticator"}).click();
      await mfa.getByText(account.email,{exact:true}).waitFor();
      await mfa.getByRole("button",{name:"Cancel"}).click();
      stage = role + " logout";
      if (await button("Log out").isVisible()) {
        await button("Log out").click();
        if (await page.getByRole("dialog").isVisible())
          await page
            .getByRole("dialog")
            .getByRole("button", { name: /log out|sign out/i })
            .last()
            .click();
        await page.waitForSelector("#signin-email");
      } else throw Error("Missing sign-out");
      console.log(role, tabs.length, "tabs, profile MFA and logout OK");
      await page.close();
    }
    if (failures.length) {
      console.error(failures);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error("Browser smoke failed at " + stage + " (" + e.name + ")");
  process.exitCode = 1;
});
