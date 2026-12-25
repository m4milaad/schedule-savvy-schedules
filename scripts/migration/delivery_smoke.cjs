const { launch, origin } = require("./browser_target.cjs");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
let stage = "startup";
const base = origin + "/";
const email = "check-" + randomUUID() + "@example.invalid";
async function link(path) {
  for (let n = 0; n < 25; n++) {
    await new Promise((resolve) => setTimeout(resolve, 1600));
    try {
      const value = execFileSync(
        "python",
        [
          "-c",
          "from scripts.migration.local_mail import latest, COMPOSE; import sys, os; " +
          "COMPOSE.extend(['-p',os.environ['QA_ADMIN_PROJECT']] if os.getenv('CAMPUS_QA')=='1' else []); print(latest(sys.stdin.readline().strip()))",
        ],
        {
          input: email,
          stdio: ["pipe", "pipe", "pipe"],
          env: { ...process.env, PYTHONPATH: "scripts/migration" },
        },
      )
        .toString()
        .trim();
      if (value.startsWith(base + path + "#")) return value;
      if (process.env.CAMPUS_QA === "1" && value.startsWith("http://127.0.0.1:8080/" + path + "#"))
        return base + path + new URL(value).hash;
    } catch {}
  }
  throw Error("SMTP capture timeout");
}
async function main() {
  const browser = await launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: process.env.CAMPUS_FIREFOX !== "1",
    });
    page.setDefaultTimeout(7500);
    await page.route("**/*", (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort(),
    );
    await page.goto(base);
    await page.waitForSelector("#signin-email");
    console.log(
      "Phone login fits:",
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const post = async (path, values) =>
      page.evaluate(
        async ({ path, values }) => {
          const token = await (await fetch("/api/v1/auth/csrf/")).json();
          const res = await fetch("/api/v1/" + path + "/", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": token.csrf,
            },
            body: JSON.stringify(values),
          });
          if (!res.ok) throw Error(res.status);
          return res.status === 204 ? null : await res.json();
        },
        { path, values },
      );
    const depts = await post("portal/query", {
      op: "select",
      table: "departments",
    });
    stage = "register";
    await post("portal/register", {
      email,
      role: "teacher",
      full_name: "Test Instructor",
      department: depts.data[0].dept_id,
      password: randomUUID() + "Aa1!",
    });
    stage = "verify";
    const verify = await link("email-verified");
    if (!verify.startsWith(base + "email-verified#")) throw Error();
    const [r] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/auth/verify/")),
      page.goto(verify),
    ]);
    console.log("Email verification HTTP", r.status());
    if (!r.ok()) throw Error();
    stage = "recover";
    await post("auth/recover", { email });
    const url = await link("reset-password");
    if (!url.startsWith(base + "reset-password#")) throw Error();
    await page.goto(url);
    stage = "reset";
    const pw = randomUUID() + "Za1!";
    await page.fill("#password", pw);
    await page.fill("#confirm-password", pw);
    const [s] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/auth/reset/")),
      page.press("#confirm-password", "Enter"),
    ]);
    console.log("Password reset HTTP", s.status());
    if (!s.ok()) throw Error();
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error("Failed", stage, e.name);
  process.exitCode = 1;
});
