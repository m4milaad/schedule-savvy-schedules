// Run only via admin_drill.py --security, with fresh data and a private mail sink.
const { launch } = require("./browser_target.cjs");
const { TOTP } = require("otpauth");
const { execFileSync } = require("node:child_process");
const { teacher, admin } = JSON.parse(
  require("node:fs").readFileSync("campus-accounts.local", "utf8"),
);
const project = process.env.QA_ADMIN_PROJECT;
if (!/^acadex-admin-drill-[a-f0-9]{10}$/.test(project))
  throw Error("Requires a disposable project");
const base = process.env.CAMPUS_QA === "1" ? "http://127.0.0.1:18080/" : "http://127.0.0.1:8193/";
let stage = "initialization";

async function main() {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    await page.route("**/*", (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    async function profile(account, label) {
      await page.goto(base);
      if (account.authenticator)
        page.once("dialog", (d) =>
          d.type() === "prompt"
            ? d.accept(new TOTP({ secret: account.authenticator }).generate())
            : d.dismiss(),
        );
      await page.fill("#signin-email", account.email);
      await page.fill("#signin-password", account.password);
      await page.press("#signin-password", "Enter");
      await page.waitForURL("**/*-dashboard");
      const consent = page.getByRole("button", { name: "Essential only" });
      if (await consent.isVisible()) await consent.click();
      await page
        .locator("nav")
        .getByRole("button", { name: label, exact: true })
        .click();
      await page.getByTestId("profile-mfa").waitFor();
    }
    const submit = () =>
      page
        .locator("form:has([name=password]), form:has([name=otp])")
        .locator("button[type=submit]")
        .click();
    async function start(mode, account, proof) {
      if (mode === "recover") await page.fill("[name=email]", account.email);
      else
        await page
          .getByTestId("profile-mfa")
          .getByRole("button", {
            name:
              mode === "setup"
                ? "Set up authenticator"
                : "Generate new recovery codes",
          })
          .click();
      await page.fill("[name=password]", account.password);
      if (proof) await page.fill("[name=proof]", proof);
      await submit();
    }
    async function confirm() {
      const key = await page.locator("code").innerText();
      await page.fill("[name=otp]", new TOTP({ secret: key }).generate());
      await submit();
      await page.getByText("Save your recovery codes").waitFor();
      const codes = await page.locator("[role=dialog] li").allInnerTexts();
      if (new Set(codes).size !== 8) throw Error();
      return { key, codes };
    }
    stage = "enrollment";
    await profile(teacher, "Amina Dar");
    await start("setup", teacher);
    const first = await confirm();
    stage = "recovery";
    await page.getByText("I saved my codes. Sign in").click();
    await page.getByText("Lost your authenticator?").click();
    await start("recover", teacher, first.codes[0]);
    const second = await confirm();
    if (
      first.key === second.key ||
      second.codes.some((c) => first.codes.includes(c))
    )
      throw Error();
    stage = "replay prevention";
    await page.goto(base + "security");
    await start("recover", teacher, first.codes[0]);
    await page.locator("form [role=alert]").waitFor();
    stage = "admin recovery codes";
    await profile(admin, "Nadia Hassan");
    stage = "admin code rotation";
    await page.waitForTimeout(6000);
    await page.waitForTimeout(31000 - (Date.now() % 30000));
    await start(
      "codes",
      admin,
      new TOTP({ secret: admin.authenticator }).generate(),
    );
    stage = "admin code display";
    await page.getByText("Save your recovery codes").waitFor();
    stage = "failed login detection";
    await page.goto(base);
    await page.waitForSelector("#signin-email");
    await page.evaluate(async (email) => {
      const csrf = (await (await fetch("/api/v1/auth/csrf/")).json()).csrf;
      for (let i = 0; i < 3; i++) {
        const r = await fetch("/api/v1/auth/login/", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
          body: JSON.stringify({ email, password: "deliberate wrong attempt" }),
        });
        if (r.status !== 403) throw Error();
      }
    }, teacher.email);
    stage = "recovered login";
    await page.waitForTimeout(6000);
    await page.waitForTimeout(31000 - (Date.now() % 30000));
    let prompted = false;
    page.once("dialog", async (d) => {
      if (d.type() !== "prompt" || !page.url().startsWith(base))
        return d.dismiss();
      prompted = true;
      await d.accept(new TOTP({ secret: second.key }).generate());
    });
    await page.fill("#signin-email", teacher.email);
    await page.fill("#signin-password", teacher.password);
    await page.press("#signin-password", "Enter");
    await page.waitForURL("**/teacher-dashboard");
    if (!prompted) throw Error();
    stage = "Mailpit security delivery";
    execFileSync(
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
def read(path):
    return json.load(urlopen("http://mailpit:8025/api/v1/"+path,timeout=5))
messages = read("messages")["messages"]
def alerts(role):
    return [read("message/"+m["ID"])["Text"] for m in messages if m["Subject"]=="Acadex security alert" and m["To"][0]["Address"]==role+"@example.invalid"]
teacher = alerts("teacher")
for phrase in ["set up", "recovery code was used", "unsuccessful", "browser"]:
    assert sum(phrase in text for text in teacher)==(2 if phrase=="browser" else 1)
assert any("New recovery codes" in text for text in alerts("admin"))
`,
      ],
      { stdio: "ignore" },
    );
    console.log(
      "PASS profile enrollment, recovery, replay denial, admin profile codes, recovered MFA login and Mailpit alerts",
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error("Security drill failed at " + stage + " (" + e.name + ")");
  process.exitCode = 1;
});
