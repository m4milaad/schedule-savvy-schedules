// Exercise the original UI with a synthetic device bridge and a separate teacher session.
const { launch, origin } = require("./browser_target.cjs");
const accounts = JSON.parse(
  require("node:fs").readFileSync("campus-accounts.local", "utf8"),
);
const base = origin + "/";
let stage = "launch";
async function main() {
  const browser = await launch();
  try {
    async function login(role) {
      stage = role + " login";
      const page = await browser.newPage({
        viewport: { width: 1440, height: 950 },
      });
      page.setDefaultTimeout(30000);
      await page.route("**/*", (route) =>
        route.request().url().startsWith(base)
          ? route.continue()
          : route.abort(),
      );
      page.on("response", (r) => {
        if (r.url().includes("/portal/") && r.status() >= 400)
          console.error(stage, new URL(r.url()).pathname, r.status());
      });
      if (role === "hod") page.on("dialog", async dialog => {
        if (dialog.type() === "prompt" && new URL(page.url()).origin === origin)
          await dialog.accept(new (require("otpauth").TOTP)({secret:accounts[role].authenticator}).generate());
        else await dialog.dismiss();
      });
      await page.goto(base, {waitUntil:"domcontentloaded", timeout:60000});
      page.on("pageerror",e=>console.error("Browser error",e.message.slice(0,100)));
      await page.fill("#signin-email", accounts[role].email);
      await page.fill("#signin-password", accounts[role].password);
      await page.press("#signin-password", "Enter");
      await page.waitForURL("**/" + role + "-dashboard");
      await button(page, "Essential only").click();
      console.log("Logged in",role);
      return page;
    }
    function button(page, name) {
      return page.getByRole("button", { name, exact: true }).first();
    }
    const student = await login("student");
    const teacher = await login("teacher");
    stage = "award roll";
    await button(teacher, "Award Roll").click();
    await button(teacher, "Select Course").click();
    await teacher.getByText("Choose a course", { exact: true }).click();
    await teacher
      .getByRole("option")
      .filter({ hasText: "CS301" })
      .first()
      .click();
    await button(teacher, "Apply").click();
    const cells = teacher.locator("tbody input[type=number]");
    await Promise.race([
      cells.first().waitFor(),
      button(teacher, "Review").waitFor(),
    ]);
    if (await button(teacher, "Review").isVisible()) {
      await button(teacher, "Review").click();
      await button(teacher, "Confirm").click();
    }
    await cells.first().waitFor();
    const firstRow = teacher.locator("tbody tr").first();
    await firstRow.getByRole("button", { name: /Prevent accidental/ }).click();
    if (await cells.first().isEditable()) throw Error("Unlocked row");
    await firstRow.getByRole("button", { name: /Edit marks for/ }).click();
    if (!(await cells.first().isEditable())) throw Error("Locked row");
    for (const input of await cells.all()) await input.fill("13");
    console.log("Filling marks complete");
    stage = "submit roll";
    await button(teacher, "Save draft").click();
    await teacher.getByText("Draft saved", {exact:true}).first().waitFor();
    await button(teacher, "Submit to HOD").click();
    await teacher.getByText("Awaiting HOD review", {exact:true}).waitFor();
    await button(student, "Marks").click();
    await student.getByText("No marks available yet").waitFor();
    const hod = await login("hod");
    stage = "HOD approval";
    await hod.getByRole("button").filter({hasText:"CS301"}).first().click();
    await hod.getByText("CS-001", {exact:true}).waitFor();
    await hod.locator("textarea").fill("Please verify the scores.");
    await button(hod, "Return for changes").click();
    await hod.getByText("Returned to the teacher.").waitFor();
    await button(teacher,"Refresh status").click();
    await teacher.getByText(/Please verify the scores/).waitFor();
    await teacher.locator('select[aria-label="Release"]').selectOption("later");
    const when = new Date(Date.now()+30000);
    const local = new Date(when.getTime()-when.getTimezoneOffset()*60000).toISOString().slice(0,19);
    await teacher.locator('input[type=datetime-local]').fill(local);
    await button(teacher,"Submit to HOD").click();
    await teacher.getByText("Awaiting HOD review", {exact:true}).waitFor();
    await button(hod,"Refresh").click();
    await hod.getByRole("button").filter({hasText:"CS301"}).first().click();
    await hod.getByText(/Scheduled for/).waitFor();
    await button(hod, "Approve release").click();
    await hod.getByText(/Approved. The release schedule/).waitFor();
    stage = "student publication";
    await student.bringToFront();
    await student.reload();
    await button(student, "Marks").click();
    await student.getByText("No marks available yet").waitFor();
    console.log("Student has no marks before the scheduled release");
    await student.getByText("CS301", {exact:true}).first().waitFor({timeout:65000});
    console.log("Award roll saved privately, reviewed and released to student");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(
    stage,
    e.name,
    e.message.split("\n").slice(0, 3).join(" ").slice(0, 220),
  );
  process.exitCode = 1;
});
