"use strict";

// Compile a trusted server-side answer catalog from the shipped exercise generators.
// Usage: node tools/basic_answers.cjs 3 en   or   node tools/basic_answers.cjs 3 2026-12-03
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {createHash} = require("node:crypto");
const files = [
  "basic-questions","handwriting-samples","curriculum","expand-math","expand-en",
  "expand-zh","expand-zh-skills","expand-life","subjects"
];
const [level, selector] = process.argv.slice(2);
if (!/^[1-8]$/.test(level) || !/^(math|en|zh|life|\d{4}-\d{2}-\d{2})$/.test(selector || "")) {
  throw Error("Expected grade 1–8 and a subject or ISO date.");
}
const ctx = vm.createContext({grade:Number(level),selector});
const root = path.join(__dirname,"..","dist","client");
const signature = createHash("sha256").update(fs.readFileSync(__filename));
for (const name of files) {
  const script = fs.readFileSync(path.join(root,name+".js"));
  signature.update(script);
  vm.runInContext(script.toString("utf8"),ctx,{filename:name+".js"});
}
const compiled = vm.runInContext(
  /^(math|en|zh|life)$/.test(selector) ? "subjectBank(grade,selector)" :
  'Array.from({length:20},(_,i)=>basicQuestion("basic-"+selector+"-"+grade+"-"+(i+1)))',ctx);
const answers = Object.create(null);
const identities = Object.create(null);
for (const q of compiled) {
  // A child's typed substitute for a handwriting score is never a gradeable answer.
  if (!q || q.kind==="ink") continue;
  if (Object.hasOwn(answers,q.id) || typeof q.answer!=="string" || !q.answer.trim()) throw Error("Invalid question.");
  answers[q.id] = q.answer;
  const prompt=q.text.normalize("NFC").trim().replace(/\s+/g," ")+(q.kind==="listen"?"\n"+q.word:"");
  identities[q.id] = createHash("sha256").update((q.subject || "math")+"\0"+prompt).digest("hex");
}
process.stdout.write(JSON.stringify({signature:signature.digest("hex"),answers,identities}));
