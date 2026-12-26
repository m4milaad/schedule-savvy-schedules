// Synthetic template round trips. Cleanup is restricted to UUIDs with a unique per-run marker.
const { launch, origin } = require("./browser_target.cjs");
const { TOTP } = require("otpauth");
const Excel = require("exceljs");
const { admin } = JSON.parse(
  require("node:fs").readFileSync("campus-accounts.local", "utf8"),
);
const base = origin + "/";
const nonce = Date.now().toString();
let stage = "login";
async function main() {
  const browser = await launch();
  const page = await browser.newPage({
    viewport: { width: 1480, height: 960 },
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (r) =>
    r.request().url().startsWith(base) ? r.continue() : r.abort(),
  );
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  page.on("dialog", (dialog) =>
    dialog.type() === "prompt" && page.url().startsWith(base)
      ? dialog.accept(new TOTP({ secret: admin.authenticator }).generate())
      : dialog.dismiss(),
  );
  const api = (table, filters, op = "select") =>
    page.evaluate(
      async (body) => {
        const csrf = (await (await fetch("/api/v1/auth/csrf/")).json()).csrf;
        const res = await fetch("/api/v1/portal/query/", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
          body: JSON.stringify(body),
        });
        if (!res.ok) throw Error("HTTP " + res.status);
        return (await res.json()).data;
      },
      { table, filters, op, columns: "*" },
    );
  const inserted = [];
  try {
    await page.goto(base);
    await page.fill("#signin-email", admin.email);
    await page.fill("#signin-password", admin.password);
    await page.press("#signin-password", "Enter");
    await page.waitForURL("**/admin-dashboard");
    await button("Essential only").click();
    let school, dept;
    for (const [tab, column, key] of [
      ["Schools", "school_name", "school_id"],
      ["Departments", "dept_name", "dept_id"],
      ["Courses", "course_name", "course_id"],
      ["Teachers", "teacher_name", "teacher_id"],
      ["Students", "student_name", "student_id"],
      ["Venues", "venue_name", "venue_id"],
      ["Sessions", "session_name", "session_id"],
      ["Holidays", "holiday_name", "holiday_id"],
    ]) {
      const table = tab.toLowerCase(),
        marker = "QA" + nonce + tab;
      stage = tab + " template";
      await button(tab).click();
      await button("Bulk Upload").click();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        button("Download Excel Template").click(),
      ]);
      const book = new Excel.Workbook();
      await book.xlsx.readFile(await download.path());
      const sheet = book.worksheets[0];
      const fields = sheet.getRow(1).values.slice(1);
      if (!fields.includes(column) || sheet.rowCount !== 2)
        throw Error("Template");
      const values = {
        [column]: marker,
        school_id: school,
        dept_id: dept,
        student_email: "s" + nonce + "@example.invalid",
        teacher_email: "t" + nonce + "@example.invalid",
        student_enrollment_no: "UNI" + nonce,
        abc_id: nonce.slice(-12),
        contact_no: "0000000000",
        course_code: "Q" + nonce.slice(-8),
        session_year: 2043,
        holiday_date: "2043-03-12",
      };
      fields.forEach((field, index) => {
        if (values[field] !== undefined)
          sheet.getCell(2, index + 1).value = values[field];
      });
      await page
        .locator("#file-upload")
        .setInputFiles({
          name: table + ".xlsx",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          buffer: Buffer.from(await book.xlsx.writeBuffer()),
        });
      stage = tab + " upload";
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/portal/query/") &&
            r.request().postDataJSON().op === "insert",
        ),
        button("Upload").click(),
      ]);
      if (!response.ok()) throw Error("HTTP " + response.status());
      const rows = await api(table, [["eq", column, marker]]);
      if (rows.length !== 1 || !rows[0][key] || rows[0][column] !== marker)
        throw Error("Parity");
      inserted.push([
        table,
        [
          ["eq", key, rows[0][key]],
          ["eq", column, marker],
        ],
      ]);
      if (tab === "Schools") school = rows[0].school_id;
      if (tab === "Departments") dept = rows[0].dept_id;
      console.log(tab, "template and import confirmed");
      if (
        ["Departments", "Courses", "Teachers", "Students", "Venues"].includes(
          tab,
        )
      ) {
        stage = tab + " edit";
        const target = page.getByRole("row").filter({ hasText: marker });
        await target.getByRole("button", { name: "Edit", exact: true }).click();
        const modal = page.getByRole("dialog");
        const input = modal.locator("input");
        let found = false;
        for (const field of await input.all()) {
          if ((await field.inputValue()) === marker) {
            await field.fill(marker + " edited");
            found = true;
            break;
          }
        }
        if (!found) throw Error("Could not identify edit field");
        const [change] = await Promise.all([
          page.waitForResponse(
            (r) =>
              r.url().endsWith("/portal/query/") &&
              r.request().postDataJSON().op === "update",
          ),
          modal.getByRole("button", { name: /^Update/ }).click(),
        ]);
        if (!change.ok()) throw Error("Edit HTTP " + change.status());
        inserted.at(-1)[1][1][2] = marker + " edited";
        await target.filter({ hasText: marker + " edited" }).waitFor();
        console.log(tab, "edit confirmed");
      }
    }
    for (const ext of ["csv", "xls"]) {
      stage = ext + " import";
      const marker = "QA" + nonce + ", " + ext;
      await button("Schools").click();
      await button("Bulk Upload").click();
      const buffer =
        ext === "csv"
          ? Buffer.from('school_name\r\n"' + marker + '"\r\n')
          : require("node:child_process").execFileSync("python", [
              "-c",
              `import sys,io; sys.path.insert(0,'.taste-skill/checks/py'); import xlwt; book=xlwt.Workbook(); sheet=book.add_sheet('QA'); sheet.write(0,0,'school_name'); sheet.write(1,0,sys.argv[1]); buf=io.BytesIO(); book.save(buf); sys.stdout.buffer.write(buf.getvalue())`,
              marker,
            ]);
      await page
        .locator("#file-upload")
        .setInputFiles({
          name: "school." + ext,
          mimeType: ext === "csv" ? "text/csv" : "application/vnd.ms-excel",
          buffer,
        });
      const [uploaded] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/portal/query/") &&
            r.request().postDataJSON().op === "insert",
        ),
        button("Upload").click(),
      ]);
      if (!uploaded.ok()) throw Error("HTTP " + uploaded.status());
      const rows = await api("schools", [["eq", "school_name", marker]]);
      if (rows.length !== 1 || rows[0].school_name !== marker)
        throw Error("Sheet contents");
      inserted.push([
        "schools",
        [
          ["eq", "school_id", rows[0].school_id],
          ["eq", "school_name", marker],
        ],
      ]);
      console.log(ext, "verified");
    }
    stage = "print";
    for (const tab of ["Students", "Teachers", "Venues", "Seating"]) {
      await button(tab).click();
      await page.waitForTimeout(500);
      if (tab === "Seating") {
        await page.getByRole("combobox").first().click();
        await page.getByRole("option").first().click();
        await button("Clear All").waitFor();
        const [file] = await Promise.all([
          page.waitForEvent("download"),
          button("Export PDF").click(),
        ]);
        const bytes = require("node:fs").readFileSync(await file.path());
        if (bytes.toString("ascii", 0, 5) !== "%PDF-")
          throw Error("Invalid PDF");
        console.log("Seat PDF export", bytes.length, "bytes");
      }
      if (process.env.CAMPUS_FIREFOX === "1") {
        await page.emulateMedia({media:"print"});
        if (!(await page.locator("body").innerText()).trim()) throw Error("Empty print view");
        await page.emulateMedia({media:"screen"});
        console.log(tab, "Firefox print layout rendered");
        continue;
      }
      const pdf = await page.pdf({
        format: "A4",
        landscape: tab === "Seating",
        printBackground: true,
      });
      if (pdf.length < 5000 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-")))
        throw Error("Output");
      console.log(tab, "print PDF", pdf.length, "bytes");
    }
  } finally {
    try {
      for (const [table, filters] of inserted.reverse()) {
        await api(table, filters, "delete");
        if ((await api(table, filters)).length) throw Error("Cleanup " + table);
      }
      console.log("Verified removal of", inserted.length, "test rows");
    } finally {
      await browser.close();
    }
  }
}
main().catch((e) => {
  console.error(stage, e.name, e.message.split("\n")[0].slice(0, 90));
  process.exitCode = 1;
});
