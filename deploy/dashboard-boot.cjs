// Externalize only the bundled loading skeleton so script-src can exclude inline code.
const fs = require("node:fs");
const path = "dist/index.html";
const html = fs.readFileSync(path, "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1 || !scripts[0][1].includes("boot-dark"))
  throw Error("Review the dashboard loading script before packaging");
fs.writeFileSync("dist/dashboard-boot.js", scripts[0][1]);
fs.writeFileSync(path, html.replace(scripts[0][0], '<script src="/dashboard-boot.js"></script>'));
