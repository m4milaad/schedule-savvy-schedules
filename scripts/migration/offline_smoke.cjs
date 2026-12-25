const { chromium } = require("playwright-core");
const base = "http://127.0.0.1:8093/";
const { student } = JSON.parse(
  require("node:fs").readFileSync("campus-accounts.local", "utf8"),
);
let stage = "launch";
async function main() {
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 920 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    stage = "service worker activation";
    await page.goto(base);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.reload();
    await page.waitForSelector("#signin-email");
    stage = "student sign-in";
    await page.fill("#signin-email", student.email);
    await page.fill("#signin-password", student.password);
    await page.press("#signin-password", "Enter");
    await page.waitForURL("**/student-dashboard");
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    await button("Essential only").click();
    await button("My courses").click();
    await page.getByText("CS301", { exact: true }).first().waitFor();
    stage = "offline private API bypass";
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    if (
      await page.evaluate(async () => {
        const cached = (
          await Promise.all(
            (await caches.keys()).map(async (k) =>
              (await caches.open(k)).keys(),
            ),
          )
        ).flat();
        if (cached.some((r) => new URL(r.url).pathname.startsWith("/api/")))
          return true;
        try {
          await fetch("/api/v1/me/");
          return true;
        } catch {
          return false;
        }
      })
    )
      throw Error("Private response cached");
    stage = "offline reload";
    const response = await page.reload({ waitUntil: "domcontentloaded" });
    if (!response?.ok() || !response.fromServiceWorker())
      throw Error("App shell unavailable");
    await page.waitForFunction(
      () => document.querySelector("#root")?.innerText.trim().length > 0,
    );
    console.log("Offline shell rendered. No cached Django response.");
    stage = "reconnect";
    await context.setOffline(false);
    await page.goto(base + "student-dashboard");
    await page.waitForURL("**/student-dashboard");
    await button("My courses").click();
    await page.getByText("CS301", { exact: true }).first().waitFor();
    console.log("Authenticated course data recovered");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(stage, e.name, e.message.split("\n")[0].slice(0, 100));
  process.exitCode = 1;
});
