// Synthetic local accounts only. Keep passwords and codes out of web assets and CI logs.
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "../..");
const accounts = JSON.parse(
  fs.readFileSync(path.join(root, "campus-accounts.local"), "utf8"),
);
const roles = ["student", "teacher", "department_admin", "admin"];
const { TOTP } = require(
  require.resolve("otpauth", {
    paths: [path.join(root, ".taste-skill/checks"), root],
  }),
);
const check = process.argv[2] === "--check";
if (!check && (!process.stdout.isTTY || !process.stdin.isTTY)) {
  throw new Error("Run in a private interactive terminal.");
}
const rows = roles.map((role) => {
  const user = accounts[role];
  if (
    user?.email !== role + "@example.invalid" ||
    !user.password ||
    (role.endsWith("admin") && !user.authenticator)
  ) {
    throw new Error("Unexpected synthetic account configuration.");
  }
  const otp = role.endsWith("admin")
    ? new TOTP({ secret: user.authenticator }).generate()
    : "";
  return {
    dashboard: role,
    email: user.email,
    password: user.password,
    code: otp,
  };
});
if (check) {
  console.log(
    "Four synthetic credentials and both code generators are available.",
  );
} else {
  console.log("Acadex local testing only — http://127.0.0.1:8080/");
  for (const row of rows) {
    console.log(
      "\n" + row.dashboard + "\n" + row.email + "\nPassword  " + row.password,
    );
    if (row.code) console.log("Admin code  " + row.code);
  }
  console.log(
    "\nCodes refresh in " +
      (30 - (Math.floor(Date.now() / 1000) % 30)) +
      " seconds. Run again for fresh codes.",
  );
}
