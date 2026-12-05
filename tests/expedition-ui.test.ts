// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { chooseNode, endTurn, newRun, play, restore, rule, SAVE_KEY, serialize, type Run } from "../src/engine";

let keyboard: EventListener | undefined;
const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const click = (selector: string) => button(selector).click();
const key = (key: string, shiftKey = false) => document.body.dispatchEvent(new KeyboardEvent("keydown", {key, shiftKey, bubbles:true, cancelable:true}));
const saved = () => restore(localStorage.getItem(SAVE_KEY))!;

async function mount(run?: Run) {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  if (run) {
    expect(restore(serialize(run))).toEqual(run);
    localStorage.setItem(SAVE_KEY, serialize(run));
  }
  localStorage.setItem("separate-project", "untouched");
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, callback, options) => {
    if (type === "keydown") keyboard = callback as EventListener;
    add(type, callback, options);
  });
  vi.resetModules();
  await import("../src/main");
}
afterEach(() => {
  if (keyboard) document.removeEventListener("keydown", keyboard);
  keyboard = undefined;
  vi.restoreAllMocks();
});

function route(tier: number) {
  const run = newRun(2718);
  run.path = ["0-0","1-0","2-1","3-1","4-1"].slice(0,tier+1);
  run.tier = tier;
  run.lane = tier < 0 || tier >= 2 ? 1 : 0;
  return run;
}

test("map and combat input reserve energy until targeting and modal focus returns safely", async () => {
  await mount();
  expect(button('[data-node="5-1"]').disabled).toBe(true);
  const help = button('[data-overlay="help"]');
  help.focus();
  help.click();
  expect(button("[data-close]")).toBe(document.activeElement);
  expect(document.querySelector("main")?.inert).toBe(true);
  expect(key("Tab")).toBe(false);
  expect(key("Tab", true)).toBe(false);
  key("d");
  expect(document.querySelector(".modal")?.getAttribute("aria-label")).toBe("help");
  key("Escape");
  expect(document.activeElement).toBe(button('[data-overlay="help"]'));
  click("[data-home]");
  expect(document.querySelector(".modal")?.getAttribute("aria-label")).toBe("help");
  click("[data-close]");
  key("d");
  expect(document.querySelector(".modal")?.textContent).toContain("Deck · 10 cards");
  key("Escape");

  click('[data-node="0-1"]');
  const initial = saved();
  const hand = initial.combat!.hand;
  const attack = hand.findIndex(c => rule(c).target);
  click("[data-target]");
  expect(saved()).toEqual(initial);
  key("0");
  expect(saved()).toEqual(initial);
  key(String(attack + 1));
  expect(document.querySelector(".turn-tip")?.textContent).toMatch(/Choose a foe/);
  expect(saved().combat!.energy).toBe(3);
  key(String(attack + 1));
  expect(document.querySelector(".turn-tip")?.textContent).not.toMatch(/Choose a foe/);
  key(String(attack + 1));
  key("Escape");
  expect(saved()).toEqual(initial);
  key(String(attack + 1));
  click("[data-target]");
  expect(saved().combat!.energy).toBe(2);
  const ward = saved().combat!.hand.find(c => c.kind === "ward")!;
  click(`[data-play="${ward.id}"]`);
  expect(saved().combat!.block).toBe(5);
  for (const pile of ["draw", "discard", "exhaust"]) {
    click(`[data-overlay="${pile}"]`);
    expect(document.querySelector(".modal")?.getAttribute("aria-label")).toBe(pile);
    if (pile === "exhaust") expect(document.querySelector(".modal")?.textContent).toContain("No cards here");
    key("Escape");
  }
  button("[data-end]").focus();
  key("Enter");
  expect(saved().combat!.turn).toBe(1);
  button("[data-end]").blur();
  key("Enter");
  expect(saved().combat!.turn).toBe(2);
  click("[data-restart]");
  click("[data-close]");
  expect(saved().phase).toBe("combat");
  click("[data-restart]");
  click("[data-new]");
  expect(saved().phase).toBe("map");
  expect(saved().seed).toBe(initial.seed + 7919);
  expect(localStorage.getItem("separate-project")).toBe("untouched");
});

test("a saved elite reward can be claimed, then completed sites and learned embers appear", async () => {
  const run = route(1);
  expect(chooseNode(run, "2-1")).toBe(true);
  const attack = run.combat!.hand.find(c => rule(c).target)!;
  run.combat!.enemies.forEach(e => (e.hp = 0));
  run.combat!.enemies[0].hp = 1;
  expect(play(run, attack.id, run.combat!.enemies[0].id)).toBe(true);
  expect(run.phase).toBe("reward");
  await mount(run);
  expect(document.querySelector("main")?.textContent).toContain("Storm Lens acquired");
  const reward = run.rewards[0];
  click(`[data-reward="${reward}"]`);
  expect(saved().deck).toHaveLength(run.deck.length + 1);
  expect(document.querySelector('[data-node="2-1"]')?.classList.contains("visited")).toBe(true);
  expect(document.querySelector(".ember-bar")?.textContent).toContain("Storm Lens");
});

test("a saved hearth offers exactly one permanent card upgrade", async () => {
  const run = route(3);
  expect(chooseNode(run, "4-1")).toBe(true);
  await mount(run);
  expect(document.querySelector("h1")?.textContent).toContain("Tend the flame");
  const first = run.deck[0];
  click(`[data-choice="${first.id}"]`);
  expect(saved().deck.find(c => c.id === first.id)?.upgraded).toBe(true);
  expect(saved().phase).toBe("map");
  expect(document.querySelector("[data-choice]")).toBeNull();
});

test("the archivist's feather survives autosave and the next battle", async () => {
  const run = route(0);
  expect(chooseNode(run, "1-0")).toBe(true);
  await mount(run);
  expect(document.querySelector("h1")?.textContent).toContain("Leave something behind");
  click('[data-choice="special"]');
  expect(saved().embers).toContain("Brass Feather");
  click('[data-node="2-0"]');
  expect(saved().combat?.block).toBe(3);
});

test("an exhausted run restores its outcome, not a new run", async () => {
  const run = newRun();
  expect(chooseNode(run, "0-1")).toBe(true);
  run.hp = 1;
  for (let turn = 0; turn < 10 && run.phase === "combat"; turn++) endTurn(run);
  expect(run.phase).toBe("lost");
  await mount(run);
  expect(document.querySelector("h1")?.textContent).toContain("Even embers find an end");
  expect(saved().hp).toBe(0);
  click("main [data-overlay='deck']");
  expect(document.querySelector(".modal")?.textContent).toContain("Deck");
});
