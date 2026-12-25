// Exercise course assignment notifications with separate real dashboard sessions.
const { launch, origin } = require("./browser_target.cjs");
const { TOTP } = require("otpauth");
const accounts = JSON.parse(require("fs").readFileSync("campus-accounts.local","utf8"));
const button = (page, name) => page.getByRole("button",{name,exact:true}).first();
let step = "setup";
async function run(){
  if (process.env.CAMPUS_QA !== "1") throw Error("Requires disposable QA data");
  const browser = await launch();
  try {
    async function login(role){
      step = role+" login";
      const page = await browser.newPage({viewport:{width:1440,height:940}});
      page.setDefaultTimeout(15000);
      await page.route("**/*",r=>r.request().url().startsWith(origin+"/") ? r.continue() : r.abort());
      page.on("response", r=>{
        if(r.url().endsWith("/portal/events/")) console.log(role,"event stream",r.status());
        if(r.status()>=400 && r.url().includes("/portal/"))console.log(role, new URL(r.url()).pathname,r.status());
      });
      const a=accounts[role];
      page.on("dialog", d => d.type()==="prompt" && a.authenticator && new URL(page.url()).origin===origin ?
        d.accept(new TOTP({secret:a.authenticator}).generate()) : d.dismiss());
      await page.goto(origin);
      await page.fill("#signin-email",a.email);
      await page.fill("#signin-password",a.password);
      await page.press("#signin-password","Enter");
      await button(page,"Essential only").click();
      return page;
    }
    const teacher=await login("teacher");
    const admin=await login("admin");
    step="Grafana";
    await button(admin,"Audit log").click();
    if(await admin.getByRole("link",{name:"Open Grafana"}).getAttribute("href")!=="http://127.0.0.1:3000/d/acadex-health") throw Error("Incorrect Grafana link");
    step="open course management";
    await button(admin,"Teachers").click();
    await admin.locator("tr").filter({hasText:"Amina Dar"}).locator('[title="Assign Courses"]').click();
    const dialog=admin.getByRole("dialog");
    const remove=button(dialog,"Remove CS304");
    const bell=teacher.getByRole("button",{name:/^Notifications/}).first();
    await bell.click();
    async function change(action,title) {
      const start=Date.now();
      const [response]=await Promise.all([
        admin.waitForResponse(r=>r.url().endsWith("/portal/query/") && r.request().postDataJSON().table==="teacher_courses" && r.request().postDataJSON().op!=="select"),
        action()
      ]);
      if(!response.ok()) throw Error("Write failed "+response.status());
      await teacher.getByText(title,{exact:true}).first().waitFor();
      await teacher.getByText(/CS304.*Software Engineering/).first().waitFor();
      console.log(title,"received in",Date.now()-start,"ms");
    }
    if(await remove.count() || await remove.isVisible()) {
      step="remove";
      await change(()=>remove.click(),"Course removed");
    }
    step="reassign";
    await dialog.getByRole("combobox").click();
    await admin.getByRole("option").filter({hasText:"CS304"}).click();
    await change(()=>button(dialog,"Assign course").click(),"Course assigned");
    await remove.waitFor();
    step="persisted alerts";
    await teacher.reload();
    await bell.click();
    for(const title of ["Course assigned","Course removed"]) await teacher.getByText(title,{exact:true}).first().waitFor();
    console.log("Course notifications persisted across reload. Grafana link verified.");
  } finally {await browser.close();}
}
run().catch(e=>{console.error(step,e.name,e.message.split("\n")[0]);process.exitCode=1});
