// Keep the planner's bundler and platform binary pinned to the root lockfile.
const fs = require("node:fs");
const { packages, lockfileVersion } = require("./package-lock.json");
const bundler = packages["node_modules/esbuild"];
const root = { name: "acadex-planner", dependencies: { esbuild: bundler.version } };
const subset = { "": root };
for (const name of ["esbuild", ...Object.keys(bundler.optionalDependencies)]) {
  const path = "node_modules/" + name;
  const item = packages[path];
  if (!item?.integrity || item.version !== bundler.version) throw Error("Check locked " + name);
  subset[path] = item;
}
fs.writeFileSync("package.json", JSON.stringify(root));
fs.writeFileSync("package-lock.json", JSON.stringify({ lockfileVersion, packages: subset }));
