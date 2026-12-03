"use strict";

// Browser acceptance against a new temporary family database. Requires Node Playwright and Chrome.
const {spawn} = require("node:child_process");
const {randomUUID} = require("node:crypto");
const {once} = require("node:events");
const {createInterface} = require("node:readline");
const path = require("node:path");
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const root = path.resolve(__dirname,"..");
const fixture = [
  "import os,tempfile,sys",
  "from threading import Thread",
  "from pathlib import Path",
  "import lan,english_catalog",
  "from contextlib import closing",
  "from student_setup import provision_student",
  "class Quiet(lan.Handler):",
  " def log_message(self,*args): pass",
  "with tempfile.TemporaryDirectory() as folder:",
  " db=Path(folder)/'fixture.sqlite3'",
  " password=os.environ['JOURNEY_TEST_PASSWORD']",
  " lan.provision_admin(db,password)",
  " provision_student(db,'journey-child',password,3)",
  " for student in ('journey-trial','journey-english'): provision_student(db,student,password,3)",
  " with closing(lan.connect(db)) as con,con:",
  "  lan.sticker_boxes.initialize(con);lan.growth_accounting.enable(con,db)",
  "  actor=con.execute('SELECT owner FROM administrators').fetchone()[0]",
  "  english_catalog.publish(con,'gz-1a',english_catalog.draft(con,'gz-1a')['revision'],actor)",
  "  for name in ('journey-trial','journey-english'): con.execute('INSERT INTO growth_enrolments(owner,start_day,actor) SELECT id,?,? FROM users WHERE name=?',(lan.homework.today(),actor,name))",
  " with lan.lan_tls.FamilyServer(('127.0.0.1',0),Quiet) as server:",
  "  host='127.0.0.1:'+str(server.server_port)",
  "  server.hosts,server.database={host},db",
  "  server.family_growth=True",
  "  print(host,flush=True)",
  "  t=Thread(target=server.serve_forever);t.start()",
  "  sys.stdin.readline();server.shutdown();t.join()"
].join("\n");

async function login(page,url,name,password) {
  await page.goto(url);
  await page.getByLabel("用户名").fill(name);
  await page.getByLabel("密码",{exact:true}).fill(password);
  await page.getByRole("button",{name:"登录",exact:true}).click();
}
async function enterAnswer(page) {
  await page.locator("#answerform").waitFor();
  const answer=await page.evaluate(()=>questionById(session.ids[session.index]).answer);
  if (await page.locator("#answer").count()) await page.locator("#answer").fill(answer);
  else await page.locator('#answerform input[value="'+answer+'"]').check();
  await page.locator("#answerform button.primary").click();
  await page.waitForFunction(()=>mounted && !syncing && !pendingRows().length && logs().length>0);
}
async function run() {
  const password=randomUUID();
  const proc=spawn(process.env.PYTHON || "python",["-u","-c",fixture],{
    cwd:root,windowsHide:true,env:{...process.env,JOURNEY_TEST_PASSWORD:password},stdio:["pipe","pipe","inherit"]
  });
  const lines=createInterface({input:proc.stdout});
  const finished=once(proc,"exit");
  const address=await Promise.race([once(lines,"line").then(v=>v[0]),finished.then(()=>null)]);
  if (!address) throw Error("Temporary server failed to start.");
  const base="http://"+address;
  let browser;
  try {
    browser=await chromium.launch({channel:process.argv[2] || "chrome",headless:true});
    const child=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
    const adult=await browser.newContext({viewport:{width:1280,height:800},serviceWorkers:"block"});
    const learner=await child.newPage(), parent=await adult.newPage(), errors=[];
    for (const page of [learner,parent]) {
      page.setDefaultTimeout(10000);
      page.on("pageerror",err=>errors.push(err.message));
    }
    await login(learner,base,"journey-child",password);
    let panel=learner.locator(".growth-journey");
    await panel.getByRole("button",{name:"自选挑战"}).click();
    await panel.getByLabel("累计有效日").selectOption("1");
    await panel.getByRole("button",{name:"开始挑战"}).click();
    await panel.getByRole("button",{name:"暂停",exact:true}).waitFor();
    await login(parent,base+"/admin","admin",password);
    await parent.locator("#workspace").waitFor();
    const id=await learner.evaluate(()=>owner);
    assert.equal((await parent.request.get(base+"/api/admin/boxes?id="+id)).status(),404);
    const config=await (await parent.request.get(base+"/api/admin/reward-rules?id="+id)).json();
    const saved=await parent.request.post(base+"/api/admin/reward-rules",{headers:{Origin:base},
      data:{scope:"household",version:config.version,keys:["math.original"],changes:{points:17,xp:9,stars:8}}});
    assert.equal(saved.status(),200,await saved.text());
    await learner.goto(base+"/#daily");
    await enterAnswer(learner);
    await learner.goto(base+"/#overview");
    await panel.getByText("累计 10 经验，距离下一级还差 20。",{exact:true}).waitFor();
    const mathWallet=(await (await learner.request.get(base+"/api/progress")).json()).wallet;
    assert.deepEqual([mathWallet.points,mathWallet.earnedPoints,mathWallet.xp,mathWallet.practiceStars],[17,17,10,8]);
    await panel.getByRole("button",{name:"自选挑战"}).click();
    await panel.getByRole("button",{name:"完成挑战"}).click();
    await panel.getByText("最近挑战经历",{exact:true}).waitFor();
    await panel.getByRole("button",{name:"时光成长册"}).click();
    await panel.getByLabel("我的一句话").fill("先画图再核对答案。");
    await panel.getByRole("button",{name:"保存这页"}).click();
    await panel.getByText("已保存成长册。",{exact:true}).waitFor();
    await Promise.all([
      learner.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/api/growth/journey") && r.status()===200),
      panel.getByRole("button",{name:"成就勋章"}).click()
    ]);
    assert.equal((await learner.request.get(base+"/api/growth/journey?view=preview")).status(),403);
    assert.equal((await learner.request.get(base+"/api/growth/journey?owner=another-learner")).status(),403);
    await parent.goto(base+"/admin#account?id="+id+"&tab=rewards");
    panel=parent.locator(".growth-journey");
    await panel.getByRole("button",{name:"时光成长册"}).click();
    await panel.getByText("先画图再核对答案。",{exact:true}).waitFor();
    await panel.getByLabel("家长的观察").fill("这次主动核对了。");
    await panel.getByRole("button",{name:"保存这页"}).click();
    await panel.getByText("已保存成长册。",{exact:true}).waitFor();
    await panel.getByRole("button",{name:"规则预演"}).click();
    await panel.getByRole("button",{name:"读取四周记录"}).click();
    await panel.getByRole("heading",{name:"怎样读这组数字"}).waitFor();
    assert.equal(await panel.locator(".gj-grid article").count(),4);
    const trial=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
    trial.setDefaultTimeout(10000);
    trial.on("pageerror",err=>errors.push(err.message));
    await login(trial,base,"journey-trial",password);
    const target=trial.locator(".growth-journey");
    await target.getByRole("button",{name:"学习小目标"}).click();
    await target.getByRole("button",{name:"预约新学目标"}).click();
    await target.getByRole("button",{name:"进入这组练习"}).click();
    await enterAnswer(trial);
    await trial.goto(base+"/#overview");
    await target.getByRole("button",{name:"学习小目标"}).click();
    await target.getByText("已入账 5 积分 · 5 经验",{exact:true}).waitFor();
    const wallet=await (await trial.request.get(base+"/api/family")).json();
    assert.equal(wallet.summary.points,5);assert.equal(wallet.summary.xp,6+wallet.ledger.find(r=>r.title==="练习首对成长经验").xp);
    assert.equal(wallet.ledgerTotal,3);
    const before=(await (await trial.request.get(base+"/api/progress")).json()).wallet;
    const studentId=await trial.evaluate(()=>owner);
    const promote=await parent.request.post(base+"/api/admin/grade",{headers:{Origin:base},
      data:{id:studentId,previousGrade:3,grade:4}});
    assert.equal(promote.status(),200,await promote.text());
    await trial.reload();
    await trial.waitForFunction(()=>mounted && grade===4);
    const after=(await (await trial.request.get(base+"/api/progress")).json()).wallet;
    assert.deepEqual([after.points,after.xp,after.stars,after.facts],[before.points,before.xp,before.stars,before.facts]);
    assert.deepEqual(await trial.evaluate(()=>[stats().n,stats().originals,stats().available]),[0,1,5]);
    await trial.goto(base+"/#rewards");
    await trial.locator("#exchange-one").click();
    await trial.waitForFunction(()=>mounted && !syncing && state.confirmedWallet?.redeemed===1);
    assert.equal(await trial.locator("#header-points").textContent(),"0");
    assert.equal(Number(await trial.locator("#header-stars").textContent()),before.stars+1);
    const english=await browser.newPage({serviceWorkers:"block"});
    await login(english,base,"journey-english",password);
    await english.locator(".growth-journey").waitFor();
    const who=await english.evaluate(()=>owner);
    async function post(path,data,status=200) {
      const res=await english.request.post(base+path,{headers:{Origin:base},data:{...data,owner:who}});
      const result=await res.json();assert.equal(res.status(),status,JSON.stringify(result)); return result;
    }
    await post("/api/english",{action:"select",book:"gz-1a"});
    const {items}=await post("/api/english",{action:"list",kind:"word"});
    const word=items.find(x=>x.en&&x.zh);
    const s=await post("/api/english",{action:"start",items:[word.id],mode:"spell",count:1,requestId:randomUUID()});
    assert.equal(s.growthTrial,true);
    await post("/api/growth/learning",{action:"reserve",domain:"english",purpose:"review",session:s.id,requestId:randomUUID()},409);
    await post("/api/growth/learning",{action:"reserve",domain:"english",purpose:"new",session:s.id,requestId:randomUUID()});
    for (let run=0;run<2;run++) {
      const answer=await post("/api/english",{action:"answer",id:s.id,index:0,answer:word.en});
      assert.deepEqual(answer.feedback.growthTarget,{points:5,xp:5});assert.equal(answer.feedback.points,0);
    }
    const home=await post("/api/english",{action:"home"});
    assert.equal(home.today.goalPoints,5);assert.equal(home.today.goalXp,5);assert.equal(home.today.points,0);
    const secondWallet=await (await english.request.get(base+"/api/family")).json();
    assert.equal(secondWallet.ledgerTotal,2);assert.equal(secondWallet.summary.points,5);
    assert.deepEqual(errors,[]);
    console.log("Passed A student math/journal/medals, parent review/forecast, B reserved math and English goals, replay, host wallet and account isolation.");
  } finally {
    if (browser) await browser.close();
    proc.stdin.end("\n");
    await finished;
    lines.close();
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
