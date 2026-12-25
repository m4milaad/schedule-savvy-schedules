// Only the disposable AVD container has access to the debugging socket.
// Keep credentials in memory and send them only to our local WebView.
const { execFileSync, spawn } = require("node:child_process");
const { Duplex } = require("node:stream");
const WebSocket = require("ws");
const { readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
const container = "acadex-emulator-1";
const origin = "http://127.0.0.1:8093";
const exec = (...args) =>
  execFileSync("docker", ["exec", container, ...args], {
    encoding: "utf8",
    timeout: 90000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
let stage = "APK process";
let proxy;
async function main() {
  const pid = exec("adb", "shell", "pidof", "com.cukacadex.campus");
  if (!/^\d+$/.test(pid)) throw Error();
  exec(
    "adb",
    "forward",
    "tcp:9222",
    "localabstract:webview_devtools_remote_" + pid,
  );
  stage = "WebView discovery";
  const pages = JSON.parse(
    exec("curl", "-sf", "http://127.0.0.1:9222/json/list"),
  );
  const target = pages.find((p) => p.url.startsWith(origin + "/"));
  if (!target) throw Error();
  const socket = new WebSocket(target.webSocketDebuggerUrl, {
    createConnection() {
      proxy = spawn(
        "docker",
        ["exec", "-i", container, "socat", "-", "TCP:127.0.0.1:9222"],
        { stdio: ["pipe", "pipe", "ignore"] },
      );
      const stream = Duplex.from({
        readable: proxy.stdout,
        writable: proxy.stdin,
      });
      stream.setNoDelay = stream.setTimeout = () => stream;
      return stream;
    },
  });
  await new Promise((ok, fail) => {
    socket.once("open", ok);
    socket.once("error", fail);
  });
  let sequence = 0;
  const evaluate = (expression) =>
    new Promise((ok, fail) => {
      const index = ++sequence;
      const receive = (raw) => {
        const message = JSON.parse(raw.toString());
        if (message.id !== index) return;
        socket.off("message", receive);
        if (!message.result || message.result.exceptionDetails)
          return fail(Error());
        ok(message.result.result.value);
      };
      socket.on("message", receive);
      socket.send(
        JSON.stringify({
          id: index,
          method: "Runtime.evaluate",
          params: {
            expression,
            returnByValue: true,
            awaitPromise: true,
            userGesture: true,
          },
        }),
      );
    });
  async function waitFor(expr) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expr)) return;
      await delay(1200);
    }
    throw Error();
  }
  stage = "WebView UI";
  await waitFor(
    '!!document.querySelector("#signin-email") || location.pathname==="/student-dashboard"',
  );
  if (await evaluate('!!document.querySelector("#signin-email")')) {
    if (process.env.CAMPUS_RETAIN_SESSION === "1") throw Error("Session lost");
    const { email, password } = JSON.parse(
      readFileSync("campus-accounts.local", "utf8"),
    ).student;
    if (!email.endsWith("@example.invalid")) throw Error();
    stage = "native sign in";
    await evaluate(`(()=>{
      if(location.origin!==${JSON.stringify(origin)})throw Error()
      for(const [name,value] of Object.entries(${JSON.stringify({ email, password })})){
        const input=document.getElementById("signin-"+name)
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value)
        input.dispatchEvent(new Event("input",{bubbles:true}))
      }
      document.getElementById("signin-email").form.requestSubmit()
    })()`);
  }
  await waitFor('location.pathname==="/student-dashboard"');
  console.log("Android WebView student dashboard OK");
  stage = "native registration";
  await waitFor(`(async()=>{
    const device=localStorage.getItem("cuk_push_token")
    if(!device?.startsWith("local-"))return false
    return (await fetch("/api/v1/portal/push/",{headers:{"X-Acadex-Device":device}})).ok
  })()`);
  console.log("Android native registration OK");
  stage = "native download";
  const file = "acadex-" + require("node:crypto").randomUUID() + ".txt";
  const bytes = Buffer.from("Synthetic download").toString("base64");
  await evaluate(
    `window.AndroidDownloads.save("${bytes}", "${file}", "text/plain")`,
  );
  await delay(2000);
  if (
    exec("adb", "shell", "cat", "/sdcard/Download/" + file) !==
    "Synthetic download"
  )
    throw Error();
  console.log("Android download bytes verified");
  if (process.env.CAMPUS_PICKER === "1") {
    stage = "native file picker";
    await evaluate(
      `(()=>{ const input=document.createElement('input'); input.type="file"; input.id="qa-picker"; input.accept="text/plain";document.body.appendChild(input); input.click() })()`,
    );
    await delay(2400);
    const tree = exec(
      "adb",
      "shell",
      "uiautomator",
      "dump",
      "/data/local/tmp/campus.xml",
    );
    const xml = exec("adb", "shell", "cat", "/data/local/tmp/campus.xml");
    const item = xml
      .split("<node")
      .find((row) => row.includes(file.slice(0, 14)));
    if (!item) throw Error("Missing recent file");
    const [x, y, u, v] = item
      .match(/bounds="([^"]*)"/)[1]
      .match(/[0-9]+/g)
      .map(Number);
    exec(
      "adb",
      "shell",
      "input",
      "tap",
      String(Math.floor((x + u) / 2)),
      String(Math.floor((y + v) / 2)),
    );
    await delay(2000);
    if (
      (await evaluate(
        'document.querySelector("#qa-picker").files[0]?.text()',
      )) !== "Synthetic download"
    )
      throw Error("File bytes differ");
    console.log("Native picker returned exact file bytes");
  }
  if (process.env.CAMPUS_BACKGROUND === "1") {
    stage = "background";
    exec("adb", "shell", "input", "keyevent", "KEYCODE_HOME");
    await delay(1800);
    if (!(await evaluate("document.hidden"))) throw Error("Still visible");
    console.log("WebView backgrounded");
  }
  socket.terminate();
  proxy.kill();
  stage = "native notification";
  const runPython = (source) =>
    execFileSync(
      "docker",
      ["exec", "-i", "acadex-backend-1", "python", "-"],
      { input: source, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] },
    ).trim();
  const inbox = `
import json
from urllib.request import urlopen
def get(endpoint):
    with urlopen("http://mailpit:8025/api/v1/"+endpoint,timeout=5) as response:
        return json.load(response)
events = [m for m in get("messages?limit=100")["messages"] if m["Subject"] == "Acadex update" and any(
    a["Address"]=="student@example.invalid" for a in m["To"])]
`;
  const previous = runPython(
    inbox + 'print(events[0]["ID"] if events else "")',
  );
  const id = require("node:crypto").randomUUID();
  const code = `from accounts.models import User; from campus.models import Notification; Notification.objects.create(id="${id}", user_id=User.objects.get(email="student@example.invalid").pk, title="Local test", message="Synthetic event",type="info",metadata={"local_mail":"pending"})`;
  execFileSync(
    "docker",
    ["exec", "acadex-backend-1", "python", "manage.py", "shell", "-c", code],
    { stdio: "ignore" },
  );
  for (let i = 0; i < 20; i++) {
    await delay(3000);
    if (
      exec("adb", "shell", "dumpsys", "notification")
        .split("\n")
        .some(
          (line) =>
            line.includes("NotificationRecord(") &&
            line.includes("pkg=com.cukacadex.campus") &&
            line.includes(id),
        )
    ) {
      console.log("Android NotificationManager delivery confirmed");
      stage = "redacted SMTP alert";
      for (let attempt = 0; attempt < 15; attempt++) {
        const verified = runPython(
          inbox +
            `
import os, django
os.environ.setdefault("DJANGO_SETTINGS_MODULE","foundation.settings")
django.setup()
from campus.models import Notification
if events and events[0]["ID"] != "${previous}" and Notification.objects.filter(pk="${id}", metadata__local_mail="sent").exists():
    body = get("message/"+events[0]["ID"])["Text"].strip()
    if body == "Open http://127.0.0.1:8093/ to review your notifications.":
        print("ok")`,
        );
        if (verified === "ok") {
          console.log("Mailpit captured redacted notification email");
          return;
        }
        await delay(2000);
      }
      throw Error();
    }
  }
  throw Error();
}
const watchdog = setTimeout(() => {
  console.error("Timeout", stage);
  proxy?.kill();
  process.exit(1);
}, 300000);
main()
  .catch((e) => {
    console.error(
      stage,
      e.name,
      ["Missing recent file", "File bytes differ", "Still visible"].includes(
        e.message,
      )
        ? e.message
        : "",
    );
    process.exitCode = 1;
  })
  .finally(() => {
    clearTimeout(watchdog);
    proxy?.kill();
  });
