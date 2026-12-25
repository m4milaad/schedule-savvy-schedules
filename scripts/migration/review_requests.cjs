// Exercise department reviews with separate real dashboard sessions.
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
    const dept=await login("department_admin");
    const student=await login("student");
    const teacher=await login("teacher");
    const submit = async (page, path, action) => {
      const [response] = await Promise.all([
        page.waitForResponse(r=>r.url().endsWith("/portal/"+path+"/") && r.request().method()==="POST" &&
          (path!=="query" || r.request().postDataJSON().op!=="select")),
        action()
      ]);
      if (!response.ok()) throw Error("Request failed "+response.status());
    };
    step="library";
    await button(dept,"Library requests").click();
    await button(student,"Library").click();
    await student.getByPlaceholder(/Search by title/).fill("Computer Networks");
    for (const [request,confirm] of [["Request","Confirm issue"],["Renew","Confirm renewal"],["Return","Confirm return"]]){
      step=request;
      await submit(student,"library",()=>button(student,request).click());
      step=confirm;
      await submit(dept,"library-requests",()=>button(dept,confirm).click());
      await dept.getByText(/No pending requests/).first().waitFor();
      console.log(step,"OK");
    }
    await button(student,"Renew").waitFor({state:"hidden"});
    step="staff leave";
    await button(dept,"Leave requests").click();
    await button(teacher,"Apply for leave").click();
    await button(teacher,"New Application").click();
    for(const [label,day] of [["Select start date","10"],["Select end date","11"]]){
      await button(teacher,label).click();
      await teacher.getByRole("button",{name:/next month/i}).last().click();
      await teacher.getByRole("grid").getByText(day,{exact:true}).click();
      await teacher.keyboard.press("Escape");
      await teacher.getByRole("grid").first().waitFor({state:"hidden"});
    }
    const reason="QA teacher "+Date.now();
    await teacher.locator("#reason").fill(reason);
    await submit(teacher,"query",()=>button(teacher,"Submit Application").click());
    step="approve staff leave";
    const row=dept.getByRole("row").filter({hasText:reason});
    await submit(dept,"query",()=>button(row,"Approve").click());
    await teacher.getByText(/^approved$/i).first().waitFor();
    console.log("Teacher application, department approval and live receipt OK");
  } finally {await browser.close();}
}
run().catch(e=>{console.error(step,e.name,e.message.split("\n")[0]);process.exitCode=1});
