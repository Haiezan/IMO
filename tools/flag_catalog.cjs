"use strict";
// Run the same local generators as basic_answers.cjs. No questions come from a player.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const grade = Number(process.argv[2]);
if (!Number.isInteger(grade) || grade < 1 || grade > 8) throw Error("Invalid grade");
const ctx = vm.createContext({grade});
for (const name of ["basic-questions","handwriting-samples","curriculum","expand-math",
                    "expand-en","expand-zh","expand-zh-skills","expand-life","subjects"]) {
  const file = path.join(__dirname, "..", "dist", "client", name + ".js");
  vm.runInContext(fs.readFileSync(file,"utf8"), ctx, {filename:file});
}
const questions = vm.runInContext('["math","en","zh","life"].flatMap(s=>subjectBank(grade,s))',ctx);
process.stdout.write(JSON.stringify(questions));
