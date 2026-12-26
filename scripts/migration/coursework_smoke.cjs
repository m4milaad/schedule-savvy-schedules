// Exercise the original UI with a synthetic device bridge and a separate teacher session.
const { launch, origin } = require("./browser_target.cjs");
const { randomUUID } = require("node:crypto");
const accounts = JSON.parse(
  require("node:fs").readFileSync("campus-accounts.local", "utf8"),
);
const base = origin + "/";
const token = "local-" + randomUUID();
const title = "Synthetic coursework " + Date.now();
let stage = "launch";
async function main() {
  const browser = await launch();
  try {
    async function login(role) {
      stage = role + " login";
      const page = await browser.newPage({
        viewport: { width: 1440, height: 950 },
      });
      page.setDefaultTimeout(9000);
      await page.route("**/*", (route) =>
        route.request().url().startsWith(base)
          ? route.continue()
          : route.abort(),
      );
      if (role === "student")
        await page.addInitScript((t) => {
          window.AndroidPush = { register: () => window.onAndroidPushToken(t) };
        }, token);
      page.on("response", (r) => {
        if (r.url().includes("/portal/") && r.status() >= 400)
          console.error(stage, new URL(r.url()).pathname, r.status());
      });
      if (role === "hod") page.on("dialog", async dialog => {
        if (dialog.type() === "prompt" && new URL(page.url()).origin === origin)
          await dialog.accept(new (require("otpauth").TOTP)({secret:accounts[role].authenticator}).generate());
        else await dialog.dismiss();
      });
      await page.goto(base);
      await page.fill("#signin-email", accounts[role].email);
      await page.fill("#signin-password", accounts[role].password);
      await page.press("#signin-password", "Enter");
      await page.waitForURL("**/" + role + "-dashboard");
      await button(page, "Essential only").click();
      return page;
    }
    function button(page, name) {
      return page.getByRole("button", { name, exact: true }).first();
    }
    function write(page, table) {
      return page.waitForResponse((r) => {
        if (!r.url().endsWith("/portal/query/")) return false;
        const q = r.request().postDataJSON();
        return q.table === table && q.op !== "select";
      });
    }
    const student = await login("student");
    const feed = () =>
      student.request.get(base + "api/v1/portal/push/", {
        headers: { "X-Acadex-Device": token },
      });
    const teacher = await login("teacher");
    stage = "push registration";
    if (!(await feed()).ok()) throw Error();
    const submit = async (page, table, control) => {
      const [result] = await Promise.all([write(page, table), control.click()]);
      if (!result.ok()) throw Error("HTTP " + result.status());
    };
    if (process.env.CAMPUS_SUBMISSION_ONLY !== "1") {
      stage = "library request";
      await button(student, "Library").click();
      await student
        .getByPlaceholder(/Search by title/)
        .fill("Computer Networks");
      const [library] = await Promise.all([
        student.waitForResponse((r) => r.url().endsWith("/portal/library/")),
        button(
          student.getByRole("row").filter({ hasText: "Computer Networks" }),
          "Request",
        ).click(),
      ]);
      if (!library.ok()) throw Error();
      console.log("Library search and staff request confirmed");
      stage = "leave application";
      await button(student, "Leave").click();
      await student.getByRole("tab", { name: "Apply for Leave" }).click();
      await student.getByText("Select leave type", { exact: true }).click();
      await student.getByRole("option", { name: "Personal Leave" }).click();
      for (const day of ["10", "11"]) {
        await button(student, "Pick a date").click();
        await student.getByRole("button", { name: /next month/i }).click();
        await student.getByRole("grid").getByText(day, { exact: true }).click();
        await student.keyboard.press("Escape");
        await student.getByRole("grid").first().waitFor({ state: "hidden" });
      }
      await student.getByPlaceholder(/Explain the reason/).fill(title);
      await submit(
        student,
        "leave_applications",
        button(student, "Submit Application"),
      );
      stage = "teacher leave review";
      await button(teacher, "Leave requests").click();
      const row = teacher.getByRole("row").filter({ hasText: title });
      await submit(teacher, "leave_applications", button(row, "Approve"));
      await submit(teacher, "leave_applications", button(row, "Revoke"));
      await row.getByText("revoked", { exact: true }).waitFor();
      console.log("Leave request, approval and revocation confirmed");
      stage = "teacher notice";
      await button(teacher, "Notices").click();
      await button(teacher, "Create Notice").click();
      await teacher.getByPlaceholder("Enter notice title").fill(title);
      await teacher
        .getByPlaceholder("Enter notice content")
        .fill("Synthetic announcement");
      await submit(teacher, "notices", button(teacher, "Publish Notice"));
      stage = "student notice";
      await button(student, "Notices").click();
      await student.getByText(title, { exact: true }).first().waitFor();
      console.log("Department notice visible");
      stage = "resource upload";
      await button(teacher, "Resources").click();
      await button(teacher, "Upload Resource").click();
      await teacher.fill("#title", "Resource " + title);
      await teacher.getByText("Select course", { exact: true }).click();
      await teacher
        .getByRole("option")
        .filter({ hasText: "CS301" })
        .first()
        .click();
      await teacher.fill("#fileUrl", "https://example.invalid/worksheet.pdf");
      await submit(
        teacher,
        "resources",
        teacher
          .locator('form button[type="submit"]')
          .filter({ hasText: "Upload Resource" }),
      );
      stage = "student resources";
      await button(student, "Resources").click();
      await student
        .getByText("Resource " + title, { exact: true })
        .first()
        .waitFor();
      console.log("Teacher resource visible");
      const resource = student
        .getByRole("row")
        .filter({ hasText: "Resource " + title });
      stage = "bookmark resource";
      await submit(
        student,
        "resource_bookmarks",
        resource.getByRole("button").first(),
      );
      await student.getByRole("tab", { name: /Bookmarked/ }).click();
      await resource.first().waitFor();
      console.log("Resource bookmark verified");
    }
    stage = "assignment form";
    await button(teacher, "Assignments").click();
    await button(teacher, "Create Assignment").click();
    await teacher.fill("#title", title);
    await teacher.fill("#description", "Prepare a database diagram");
    await teacher.getByText("Select course", { exact: true }).click();
    await teacher
      .getByRole("option")
      .filter({ hasText: "CS301" })
      .first()
      .click();
    stage = "due date";
    await button(teacher, "Select due date").click();
    await teacher.getByRole("button", { name: /next month/i }).click();
    await teacher.getByRole("grid").getByText("15", { exact: true }).click();
    await teacher.keyboard.press("Escape");
    stage = "teacher attachment";
    const answer = new (require("jspdf").jsPDF)();
    answer.text("Synthetic answer", 20, 20);
    const file = {
      name: "diagram.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(answer.output("arraybuffer")),
    };
    async function drop(target) {
      await target.locator(".acadex-drop").evaluate((zone, bytes)=>{
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([new Uint8Array(bytes)],"diagram.pdf",{type:"application/pdf"}));
        for (const type of ["dragover","drop"]) zone.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}));
      }, Array.from(file.buffer));
      await target.getByText("diagram.pdf",{exact:true}).first().waitFor();
    }
    async function preview(page, target, label){
      stage = label+" preview";
      await button(target,label).click();
      await page.locator('canvas[aria-label="PDF preview"]').waitFor();
      await page.waitForFunction(()=>document.querySelector('canvas[aria-label="PDF preview"]')?.width>305);
      await page.keyboard.press("Escape");
    }
    await drop(teacher.locator("form").filter({has:teacher.locator("#title")}));
    stage = "publish";
    const [saved] = await Promise.all([
      write(teacher, "assignments"),
      teacher
        .locator('form button[type="submit"]')
        .filter({ hasText: "Create Assignment" })
        .click(),
    ]);
    if (!saved.ok()) throw Error();
    stage = "emulated push";
    const events = (await (await feed()).json()).messages;
    if (!events.some((m) => m.title === "Assignment" && m.message === title))
      throw Error();
    console.log(
      "Registered WebView bridge and received assignment notification",
    );
    stage = "student assignment";
    await button(student, "Assignments").click();
    const card = student
      .locator("div.p-4.border.rounded-lg")
      .filter({ hasText: title })
      .first();
    const task = teacher.getByRole("row").filter({hasText:title});
    await task.getByText("CS301",{exact:true}).waitFor();
    await preview(teacher,task,"View assignment");
    await preview(student,card,"View assignment");
    stage="hold to deactivate";
    await button(task,"Hold to deactivate").click();
    await button(task,"Hold to deactivate").click({delay:1050});
    await button(task,"Hold to activate").waitFor();
    await card.waitFor({state:"hidden"});
    await button(task,"Hold to activate").click({delay:1050});
    await card.waitFor();
    console.log("Course label, teacher and student previews, hold activation and live visibility OK");
    await button(card, "Submit").click();
    stage = "student upload";
    const dialog = student.getByRole("dialog");
    await drop(dialog);
    const [result] = await Promise.all([
      student.waitForResponse((r) => r.url().endsWith("/portal/upload/")),
      button(dialog, "Submit Assignment").click(),
    ]);
    if (!result.ok()) throw Error();
    await card.getByText("Submitted", { exact: true }).first().waitFor();
    stage = "live teacher notification";
    const submittedAt = Date.now();
    const toast = teacher
      .locator("[data-sonner-toast]")
      .filter({ hasText: title })
      .filter({ hasText: "Assignment submitted" });
    await toast.waitFor({ timeout: 5000 });
    console.log(
      "Teacher submission toast observed after",
      Date.now() - submittedAt,
      "ms from student confirmation",
    );
    await button(toast, "View submissions").click();
    const review = teacher.getByRole("dialog");
    await review.getByText("Samir Khan").waitFor();
    await review.getByText("diagram.pdf").waitFor();
    stage = "teacher PDF review";
    await preview(teacher,review,"Preview");
    await preview(student,card,"Preview submission");
    stage = "live resubmission";
    await button(card, "Resubmit").click();
    await dialog
      .locator('input[type="file"]')
      .setInputFiles({ ...file, name: "revision.pdf" });
    await Promise.all([
      student.waitForResponse((r) => r.url().endsWith("/portal/upload/") && r.ok()),
      button(dialog, "Submit Assignment").click(),
    ]);
    await review.getByText("revision.pdf").waitFor({ timeout: 5000 });
    await teacher.keyboard.press("Escape");

    await button(task, "View submissions (1)").click();
    await review.getByText("revision.pdf").waitFor();
    await teacher.keyboard.press("Escape");
    console.log("Teacher verified PDF bytes, live revision and one submission");
    stage = "saved teacher notification";
    await teacher.reload();
    await teacher
      .getByRole("button", { name: /^Notifications/ })
      .first()
      .click();
    const notice = teacher
      .locator("[role=dialog] .border-l-4")
      .filter({ hasText: title })
      .filter({ hasText: "Assignment resubmitted" });
    await button(notice, "View submissions").click();
    await review.getByText("revision.pdf").waitFor();
    const [downloaded] = await Promise.all([
      teacher.waitForEvent("download"),
      review.getByRole("link", { name: "Download" }).click(),
    ]);
    if (
      !require("node:fs")
        .readFileSync(await downloaded.path())
        .equals(file.buffer)
    )
      throw Error("Incorrect download");
    await teacher.keyboard.press("Escape");
    console.log(
      "Saved bell notification, dashboard navigation and download confirmed after reload",
    );
    stage="publish grade";
    await button(task,"View submissions (1)").click();
    await button(review,"Grade").click();
    await review.locator('input[name=marks]').fill("4.5");
    await review.locator('textarea[name=feedback]').fill("Clear diagram and strong reasoning.");
    await button(review,"Publish grade").click();
    await button(review,"Edit grade").waitFor();
    stage="live grade and feedback";
    await card.getByText("Score: 4.5/5").waitFor({timeout:5000});
    await card.getByText(/Clear diagram and strong reasoning/).waitFor();
    await button(student.locator("[data-sonner-toast]").filter({hasText:"Assignment graded"}),"View feedback").click();
    if(await button(card,"Resubmit").isVisible())throw Error("Graded resubmission");
    await teacher.keyboard.press("Escape");
    console.log("Live private marks, feedback, student grade notification and locked submission OK");
    if (process.env.CAMPUS_SUBMISSION_ONLY === "1") return;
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
    stage = "award roll workbook round trip";
    const download = async (name) => {
      const [xlsx] = await Promise.all([
        teacher.waitForEvent("download"),
        button(teacher, name).click(),
      ]);
      const workbook = new (require("exceljs").Workbook)();
      await workbook.xlsx.readFile(await xlsx.path());
      if (workbook.worksheets[0].getCell("A2").text !== "CS-001")
        throw Error("Missing enrolment");
      return xlsx.path();
    };
    const template = await download("Template");
    await cells.first().fill("2");
    await teacher
      .locator('input[accept*="xlsx"]')
      .first()
      .setInputFiles({
        name: "award.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: require("node:fs").readFileSync(template),
      });
    await teacher.waitForFunction(
      () => document.querySelector("tbody input[type=number]")?.value === "13",
    );
    await download("Export");
    console.log("Award roll template, import and export confirmed");
    stage = "submit roll";
    await button(teacher, "Save draft").click();
    await teacher.getByText("Draft saved", {exact:true}).first().waitFor();
    await button(teacher, "Submit to HOD").click();
    await teacher.getByText("Awaiting HOD review", {exact:true}).waitFor();
    await button(student, "Marks").click();
    const hod = await login("hod");
    stage = "HOD approval";
    await hod.getByRole("button").filter({hasText:"CS301"}).first().click();
    await hod.getByText("CS-001", {exact:true}).waitFor();
    await button(hod, "Approve release").click();
    await hod.getByText(/Approved. The release schedule/).waitFor();
    stage = "student publication";
    await student.getByText("CS301", {exact:true}).first().waitFor({timeout:45000});
    console.log("Award roll saved privately, reviewed and released to student");
    stage = "manual ESE result";
    await button(teacher, "ESE results").click();
    await button(teacher, "Manual Entry").click();
    const form = teacher.getByRole("dialog");
    await form.getByText("Select programme", { exact: true }).click();
    await teacher.getByRole("option").first().click();
    await form.getByText("Select semester", { exact: true }).click();
    await teacher.getByRole("option", { name: "5th Semester" }).click();
    const code = "QA" + Date.now();
    await form
      .getByPlaceholder("Enrollment number")
      .first()
      .fill("CS-001");
    await form
      .getByPlaceholder(/BT-201/)
      .first()
      .fill(code);
    await form.locator("input[type=number]").nth(0).fill("20");
    await form.locator("input[type=number]").nth(1).fill("40");
    await submit(teacher, "ese_results", button(form, "Save Results"));
    await button(student, "ESE result").click();
    await student.getByText(code, { exact: true }).first().waitFor();
    console.log("Manual ESE results visible to enrollee");
    stage = "ESE PDF preview";
    await button(teacher, "Upload PDF").click();
    await form.getByText("Select programme", { exact: true }).click();
    await teacher.getByRole("option").first().click();
    await form.getByText("Select semester", { exact: true }).click();
    await teacher.getByRole("option", { name: "5th Semester" }).click();
    const pdf = new (require("jspdf").jsPDF)({ unit: "pt" });
    pdf.setFontSize(10);
    pdf.text("BT-201", 180, 80);
    pdf.text("BT-202", 350, 80);
    pdf.text("2324UNITEST900", 40, 140);
    for (const [x, heading, score] of [
      [160, "CIA", "20"],
      [230, "ESE", "40"],
      [330, "CIA", "30"],
      [400, "ESE", "45"],
    ]) {
      pdf.text(heading, x, 110);
      pdf.text(score, x, 140);
    }
    await form.locator("input[type=file]").setInputFiles({
      name: "synthetic.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(pdf.output("arraybuffer")),
    });
    await form.getByText("Preview Parsed Results", { exact: true }).waitFor();
    await form.getByText("2324UNITEST900", { exact: true }).first().waitFor();
    await form.getByText("75", { exact: true }).first().waitFor();
    await button(form, "Cancel").click();
    console.log("Synthetic PDF extracted and previewed");
    for (const layout of ["single", "multipage", "landscape"]) {
      stage = layout + " ESE preview";
      await form.waitFor({ state: "hidden" });
      await button(teacher, "Upload PDF").click();
      const doc = new (require("jspdf").jsPDF)({
        unit: "pt",
        orientation: layout === "landscape" ? "landscape" : "portrait",
      });
      for (let index = 0; index < (layout === "multipage" ? 2 : 1); index++) {
        if (index) doc.addPage();
        doc.setFontSize(10);
        doc.text("Synthetic examination notification", 40, 50);
        doc.text("BTCS-602", 180, 80);
        doc.text("2324UNItest" + index, 40, 140);
        doc.text("CIA(50)", 160, 110);
        doc.text("ESE(50)", 230, 110);
        doc.text(index ? "AB" : "12.5", 160, 140);
        doc.text("30", 230, 140);
        if (layout !== "single") {
          doc.text("BT-208 L", 350, 80);
          doc.text("CIA(50)", 330, 110);
          doc.text("ESE(50)", 400, 110);
          doc.text("0", 330, 140);
          doc.text("45", 400, 140);
        }
      }
      await form.locator("input[type=file]").setInputFiles({
        name: layout + ".pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(doc.output("arraybuffer")),
      });
      await form.getByText("Preview Parsed Results", { exact: true }).waitFor();
      await form.getByText("42.5", { exact: true }).first().waitFor();
      if (layout === "multipage")
        await form.getByText("2324UNItest1", { exact: true }).first().waitFor();
      const count = await form.locator("tbody tr").count();
      if (count !== { single: 1, multipage: 4, landscape: 2 }[layout])
        throw Error("Unexpected preview count");
      await button(form, "Cancel").click();
      console.log(layout, "preview", count, "rows");
    }
    stage = "elective enrolment";
    await button(student, "My courses").click();
    const elective = student.getByRole("row").filter({ hasText: "CS304" });

    await student.getByRole("tab", { name: /Enrolled/ }).click();
    await button(elective, "Unenroll").click();
    await submit(
      student,
      "student_enrollments",
      button(student.getByRole("alertdialog"), "Unenroll"),
    );
    await student.getByRole("tab", { name: /Available/ }).click();
    await submit(student, "student_enrollments", button(elective, "Enroll"));
    console.log("Elective withdrawal and re-enrolment confirmed");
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
