const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const view = vm.createContext({duelSkillArt: () => "lightning"});
vm.runInContext(fs.readFileSync(path.join(__dirname, "dist/client/expedition-effects.js"), "utf8"), view);
const game = {me: 1, players: [{card: "a"}, {card: "b"}], expedition: {enemyName: "鸣雷翼龙"}};
const cards = new Map([["a", {id:"a", name: "甲"}], ["b", {id:"b", name: "乙"}]]);
const actors = view.expeditionActors(game, cards, {甲: ["落星", "g"], 乙: ["雷尾", "a"]});
const previous = {field: {impact: 55}, intent: {damage: 8, label: "落雷重击"}};
const current = {stage: 3, enemy: "thunder", intent: {damage: 0, label: "雷核蓄能"}};

test("the joint move has the same name from either seat, including duplicate partners", () => {
  const left = {...actors[0], profile: {link: "星轨"}};
  const right = {...actors[1], profile: {link: "雷光"}};
  const combo = {src: 0, dest: 2, kind: "combo", amount: 10};
  for (const team of [[left, right], [right, left]]) {
    assert.equal(view.expeditionAction(combo, team, previous, current).name, "星轨·雷光合鸣");
  }
  assert.equal(view.expeditionComboName([right, right]), "双重·雷尾");
});

test("every collectible signature schedules pitched audio and has a working animation path", () => {
  const cards = require("./dist/client/stickers/catalog.json");
  const skills = require("./dist/client/duel-skills.json");
  const notes = [];
  const param = {setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}};
  const node = () => ({connect() {}, disconnect() {}, start() {}, stop() {}});
  class Audio {
    state = "running";
    currentTime = 0;
    sampleRate = 8000;
    createGain() { return {...node(), gain: param}; }
    createOscillator() {
      return {...node(), frequency: {...param, setValueAtTime(hz) { notes.push(hz); }}};
    }
    createBuffer() { return {getChannelData: () => new Float32Array(3200)}; }
    createBufferSource() { return node(); }
    createBiquadFilter() { return {...node(), frequency: {}, Q: {}}; }
  }
  const scene = vm.createContext({
    window: {AudioContext: Audio, addEventListener() {}},
    document: {getElementById() {}, addEventListener() {}}, localStorage: {getItem() {}}, clearInterval
  });
  for (const file of ["duel-effects.js", "duel-audio.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "dist/client", file), "utf8"), scene);
  }
  const audio = vm.runInContext("duelAudio", scene);
  const poses = vm.runInContext("duelPoses", scene);
  audio.unlock();
  for (const card of cards) {
    const [, , profile] = skills[card.name];
    assert.ok(profile.link && profile.sound && poses[profile.motion], card.name);
    assert.ok(scene.signaturePoint(profile.pattern, .5, 0, profile.count).every(Number.isFinite), card.name);
    notes.length = 0;
    audio.signature([{profile, role: "self"}]);
    assert.ok(notes.length >= 2 && notes.every(hz => Number.isFinite(hz) && hz > 0), card.name);
  }
});

test("the second human sees their own named skill and their partner's separate attack", () => {
  const event = {kind: "skill", src: 1, amount: 4};
  const action = view.expeditionAction(event, actors, previous, current);
  assert.equal(action.voice, "self");
  assert.equal(action.name, "雷尾");
  assert.equal(view.expeditionAction({...event, src: 0}, actors, previous, current).name, "落星");
  assert.equal(view.expeditionAction({...event, src: 0, kind: "shot"}, actors, previous, current).voice, "ally");
});

test("enemy damage uses the resolved cast and charging or interrupted attacks produce no hit cue", () => {
  const impact = {tick: 55, kind: "impact", src: 2, dest: 0, amount: 5};
  const action = view.expeditionAction(impact, actors, previous, current);
  assert.equal(action.name, "落雷重击");
  assert.equal(action.voice, "enemy");
  assert.equal(action.theme, "thunder");
  assert.equal(view.expeditionAction(impact, actors, {...previous, intent: current.intent}, current), null);
  assert.equal(view.expeditionAction(impact, actors, {...previous, enemy: "bell", bellsBroken: 0}, {bellsBroken: 1}), null);
});

test("the same event distinguishes a rescue, a joint strike and zero damage", () => {
  const attack = {src: 0, amount: 0, kind: "shot"};
  assert.equal(view.expeditionAction(attack, actors, previous, current).result, "未造成伤害");
  const heal = view.expeditionAction({...attack, kind: "heal", amount: 6}, actors, previous, current);
  assert.equal(heal.voice, "heal");
  assert.equal(heal.result, "+6");
  assert.equal(view.expeditionAction({...attack, kind: "combo"}, actors, previous, current).voice, "combo");
});
