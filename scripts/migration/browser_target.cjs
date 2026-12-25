const { chromium, firefox } = require("playwright-core");
const origin = process.env.CAMPUS_QA === "1" ? "http://127.0.0.1:18080"
  : process.env.CAMPUS_VITE === "1" ? "http://127.0.0.1:8080" : "http://127.0.0.1:8093";
const launch = () => process.env.CAMPUS_FIREFOX === "1"
  ? firefox.launch({ headless: true }) : chromium.launch({ channel: process.env.CAMPUS_EDGE === "1" ? "msedge" : "chrome" });
module.exports = { launch, origin };
