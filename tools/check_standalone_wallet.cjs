"use strict";
// A loopback-only static server and fresh Chrome profile exercise the unchanged standalone entry point.
const {createServer}=require("node:http");
const {readFile}=require("node:fs/promises");
const {once}=require("node:events");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,"..","dist","client");
const mime={".js":"text/javascript",".html":"text/html",".css":"text/css",".svg":"image/svg+xml",
  ".json":"application/json",".webp":"image/webp",".png":"image/png"};

async function run() {
  const bank=JSON.parse((await readFile(path.join(root,"bank.js"),"utf8")).trim().replace(/^window\.BANK=/,"").replace(/;$/,""));
  const logs=[3,4].map(grade=>{
    const q=bank.find(q=>q.grade===grade && q.difficulty===5 && q.answer!=null);
    return {id:q.id,grade,day:"2025-01-03",key:"daily-"+grade+"-2025-01-03",input:q.answer,tryNo:1,ok:true};
  });
  const server=createServer(async (req,res)=>{
    try {
      const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
      const file=path.resolve(root,"."+(pathname==="/"?"/index.html":pathname));
      if (!file.startsWith(root+path.sep)) {res.writeHead(403).end();return;}
      const bytes=await readFile(file);
      res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"}).end(bytes);
    } catch {res.writeHead(404).end();}
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  let browser;
  try {
    browser=await chromium.launch({channel:process.argv[2]||"chrome"});
    const page=await browser.newPage(),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(seed=>{if(!localStorage.getItem("atlas-v1"))localStorage.setItem("atlas-v1",JSON.stringify(seed));},
      {grade:3,logs,exchanges:{3:9}});
    const url="http://127.0.0.1:"+server.address().port;
    await page.goto(url+"/#rewards");
    async function balance(points,stars) {
      await page.waitForFunction(([p,s])=>document.querySelector("#header-points")?.textContent===String(p) &&
        document.querySelector("#header-stars")?.textContent===String(s),[points,stars],{timeout:5000});
    }
    await balance(10,32);
    await page.locator("#grade").selectOption("7");await balance(10,32);
    assert.equal(await page.evaluate(()=>stats().n),0);
    await page.locator("#exchange-one").click();await balance(5,33);
    await page.reload();await balance(5,33);
    assert.equal(await page.locator("#grade").inputValue(),"7");
    await page.locator("#grade").selectOption("3");
    await page.locator("#exchange-one").click();await balance(0,34);
    assert.deepEqual(await page.evaluate(()=>state.exchanges),{3:10,7:1});
    assert.deepEqual(await page.evaluate(()=>[stats().days,stats().n]),[1,1]);
    assert.deepEqual(errors,[]);
    console.log("Passed standalone historical balance, grade changes, cross-grade spend, source receipts and study metrics.");
  } finally {
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
