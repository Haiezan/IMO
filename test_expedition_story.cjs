const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = vm.createContext({escapeHtml: value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")});
for (const name of ["expedition", "expedition-story"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "dist/client", name + ".js"), "utf8"), context);
}
function journal(expedition, phase = "play", hp = [16, 16]) {
  return context.expeditionJournal({expedition, phase, players: hp.map(hp => ({hp}))});
}

test("settlement distinguishes the last battle from expedition totals and labels older incomplete records", () => {
  const first = {enemy:"镜甲兽", casts:2, fractureDamage:4, shieldBlocked:0, healed:0};
  const last = {...first, enemy:"风桥巡卫", casts:1, fractureDamage:1};
  const html = context.expeditionComboReport({combos:3, comboReports:[first,last]}, "雷达·电光合鸣", true);
  assert.match(html, /风桥巡卫 · 本场/);
  assert.match(html, /发动次数<\/th><td>1 次<\/td><td>3 次/);
  assert.match(html, /破甲追加伤害<\/th><td>1 点<\/td><td>5 点/);
  const old = context.expeditionComboReport({enemyName:"镜甲兽", combos:2}, "双重·电光连闪", true);
  assert.match(old, /发动次数<\/th><td>未记录<\/td><td>2 次/);
  assert.match(old, /护盾抵挡伤害<\/th><td>未记录<\/td><td>未记录/);
});

test("the first reward reveals the scout aftermath and unlocks the fork on confirmation", () => {
  const reward = {chapter: 1, stage: 1, cleared: 1, screen: "reward"};
  assert.equal(journal(reward).at(-1)[1], "战后");
  assert.equal(journal({...reward, screen: "route"}).at(-1)[1], "山谷岔路");
});

test("the four-chapter journal follows the chosen paths and records witnessed boss openings", () => {
  const paths = [["camp", "elite"], ["spire", "ridge"], ["lagoon", "reef"], ["gallery", "quarry"]];
  for (const choice of [0, 1]) {
    const stamps = paths.map((routes, index) => ({chapter: index + 1, route: routes[choice]}));
    stamps[0].breaks = 1;
    const final = {...stamps[3], stamps, stage: 3, cleared: 3, screen: "battle", bellsBroken: 2};
    const entries = journal(final, "done");
    assert.equal(entries.at(-1)[1], "四章通关");
    assert.equal(entries.filter(([, label]) => label === "战后").length, 12);
    assert.deepEqual(Array.from(entries.filter(([, label]) => label === "配合破局"), e => e[0]), [1, 4]);
    for (const [index, routes] of paths.entries()) {
      const titles = entries.filter(([n]) => n === index + 1).map(([, title]) => title);
      const getTitle = route => vm.runInContext("expeditionRoutes." + route, context);
      assert.ok(titles.some(title => title.startsWith(getTitle(routes[choice]) + " · ")));
      assert.ok(titles.every(title => !title.startsWith(getTitle(routes[1 - choice]) + " · ")));
    }
  }
});

test("loss and early return keep the story at the last confirmed encounter", () => {
  const game = {chapter: 3, stage: 3, cleared: 2, screen: "battle", route: "reef", sealsOpened: 0};
  for (const [hp, ending] of [[[0, 0], "远征受挫"], [[2, 7], "收队归营"]]) {
    const entries = journal(game, "done", hp);
    assert.equal(entries.at(-1)[1], ending);
    assert.equal(entries.at(-2)[1], "一人一枚潮印");
    assert.equal(entries.filter(([, label]) => label === "战后").length, 2);
  }
});
