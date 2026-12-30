// Choosing, keeping and throwing away, with a clock and chance that we decide. Run with: node --test
import assert from "node:assert/strict";
import { test } from "node:test";
import { COUNT, KEEP, LIBRARY, advance, arrange, blank, fitting, pictures, settle, swap, tapped, understand, wanted, wordFor } from "./views.js";

const DAY = 86_400_000;
const T0 = Date.UTC(2027, 0, 1);

/** Chance that can be repeated. */
function dice(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const raw = (id, ages = [1, 4], more = {}) => ({
  id, ages, emoji: "x", color: "#112233", video: `${id}.mp4`, still: `${id}.jpg`, bytes: 4e6, rev: "r1",
  words: { en: { name: id, audio: `en/${id}.m4a` } }, ...more,
});
const many = (n, ages, name = "c") => Array.from({ length: n }, (_, i) => raw(`${name}${i}`, ages));
const cardsOf = (list) => understand({ version: 1, cards: list }).cards;
const ids = (set) => set.cards.map((c) => c.id);
const unique = (list) => assert.equal(new Set(list).size, list.length, "a card is there twice");

/** What the screen does at one moment: get in order, then swap for as long as there's something to swap. */
function visit(state, cards, age, wall, random) {
  const now = advance(state, wall);
  settle(state, cards, age, now, random);
  const swaps = [];
  for (let s; (s = swap(state, cards, age, now, random)); ) {
    swaps.push(s);
    assert.ok(swaps.length <= COUNT, "swapping without end");
  }
  return swaps;
}

test("picks 12 different cards for the age, by chance", () => {
  const cards = cardsOf([...many(40, [1, 4]), ...many(20, [5, 6], "old")]);
  const seen = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const set = settle(blank(), cards, 3, T0, dice(seed));
    assert.equal(set.cards.length, COUNT);
    unique(ids(set));
    assert.ok(ids(set).every((id) => !id.startsWith("old")));
    ids(set).forEach((id) => seen.add(id));
  }
  assert.equal(seen.size, 40, "every card gets a chance");
});

test("chance at its edges still gives a card", () => {
  for (const edge of [0, 0.999999999, 1]) assert.equal(settle(blank(), cardsOf(many(20)), 2, T0, () => edge).cards.length, COUNT);
});

test("getting in order again changes nothing", () => {
  const cards = cardsOf(many(40)), state = blank(), random = dice();
  visit(state, cards, 2, T0, random);
  const before = ids(state.sets[2]);
  for (let i = 1; i < 100; i++) assert.deepEqual(visit(state, cards, 2, T0 + i * 60_000, random), []);
  assert.deepEqual(ids(state.sets[2]), before);
});

test("a card nobody opened goes after exactly 7 days, one that was opened stays", () => {
  const cards = cardsOf(many(40)), state = blank(), random = dice();
  visit(state, cards, 2, T0, random);
  const first = ids(state.sets[2]);
  tapped(state, first[4], advance(state, T0 + 3 * DAY));
  assert.equal(visit(state, cards, 2, T0 + KEEP - 1, random).length, 0);
  const swaps = visit(state, cards, 2, T0 + KEEP, random);
  assert.equal(swaps.length, COUNT - 1);
  const after = ids(state.sets[2]);
  assert.equal(after[4], first[4], "and it's still in the same place");
  assert.ok(after.every((id, i) => i === 4 || !first.includes(id)));
  unique(after);
  assert.deepEqual(visit(state, cards, 2, T0 + 3 * DAY + KEEP, random).map((s) => s.out), [first[4]]);
});

test("cards that were never here come before ones that were, and those that left longest ago before the rest", () => {
  const cards = cardsOf(many(48)), state = blank(), random = dice(7), seen = new Set();
  for (let week = 0; week < 4; week++) {
    visit(state, cards, 2, T0 + week * KEEP, random);
    for (const id of ids(state.sets[2])) assert.ok(!seen.has(id), "was here before, while others never were"), seen.add(id);
  }
  assert.equal(seen.size, 48);
  // Now everything has been here. The next ones are from the oldest weeks, never last week's.
  const left = { ...state.sets[2].left };
  const lately = Object.keys(left).filter((id) => left[id] === Math.max(...Object.values(left)));
  const swaps = visit(state, cards, 2, T0 + 4 * KEEP, random);
  assert.equal(swaps.length, COUNT);
  assert.ok(swaps.slice(0, 6).every((s) => !lately.includes(s.in)));
});

test("few spare cards never go round and round", () => {
  for (const n of [1, 8, 12, 13, 16, 20]) {
    const cards = cardsOf(many(n)), state = blank(), random = dice(n);
    let swaps = 0;
    for (let hour = 0; hour <= 70 * 24; hour++) {
      swaps += visit(state, cards, 2, T0 + hour * 3_600_000, random).length;
      assert.equal(state.sets[2].cards.length, Math.min(n, COUNT));
      unique(ids(state.sets[2]));
    }
    const spare = Math.max(0, n - COUNT);
    assert.ok(swaps <= spare * 10, `${n} cards: ${swaps} swaps in 10 weeks`);
    if (spare) assert.ok(swaps >= spare * 5, `${n} cards: they do change, ${swaps}`);
  }
});

test("a month on a wall nobody touches costs no more than 12 cards a week", () => {
  const cards = cardsOf(many(80)), state = blank(), random = dice(3);
  let fetched = 0;
  for (let hour = 0; hour < 28 * 24; hour++) fetched += visit(state, cards, 2, T0 + hour * 3_600_000, random).length;
  assert.equal(fetched, 3 * COUNT);
});

test("few cards for an age: all of them, and the closest others up to 8. None: the closest, and it says so", () => {
  const cards = cardsOf([...many(3, [9, 10], "nine"), ...many(10, [3, 6], "six"), ...many(30, [1, 3], "small")]);
  const nine = fitting(cards, 9);
  assert.equal(nine.none, false);
  assert.equal(nine.cards.length, 13);
  assert.ok(nine.cards.slice(0, 3).every((c) => c.id.startsWith("nine")));
  assert.ok(!nine.cards.some((c) => c.id.startsWith("small")));
  const twelve = fitting(cards, 12);
  assert.equal(twelve.none, true);
  assert.ok(twelve.cards.some((c) => c.id.startsWith("nine")));
  assert.equal(fitting(cards, 2).none, false);
  assert.equal(fitting(cardsOf(many(2)), 12).cards.length, 2);
});

test("every age gets something from a library like today's", () => {
  const cards = cardsOf([...many(37, [1, 4], "a"), ...many(29, [2, 5], "b"), ...many(16, [3, 6], "c")]);
  for (let age = 1; age <= 12; age++) {
    const set = settle(blank(), cards, age, T0, dice(age));
    assert.equal(set.cards.length, COUNT, `age ${age}`);
    assert.equal(fitting(cards, age).none, age > 6);
  }
});

test("a card that was removed from the library makes room, and the others don't move", () => {
  const list = many(40), state = blank(), random = dice();
  visit(state, cardsOf(list), 2, T0, random);
  const before = ids(state.sets[2]);
  const fewer = cardsOf(list.filter((c) => c.id !== before[3] && c.id !== before[7]));
  settle(state, fewer, 2, T0 + 1000, random);
  const after = ids(state.sets[2]);
  unique(after);
  assert.equal(after.length, COUNT);
  before.forEach((id, i) => (i === 3 || i === 7 ? assert.notEqual(after[i], id) : assert.equal(after[i], id)));
  // Down to almost nothing, and back.
  assert.equal(settle(state, cardsOf(list.slice(0, 2)), 2, T0 + 2000, random).cards.length, 2);
  assert.equal(settle(state, cardsOf(list), 2, T0 + 3000, random).cards.length, COUNT);
});

test("two ages share files, and a file goes when no age needs it", () => {
  const cards = cardsOf(many(14, [1, 6])), state = blank(), random = dice();
  settle(state, cards, 2, T0, random);
  settle(state, cards, 5, T0, random);
  const all = new Set([...ids(state.sets[2]), ...ids(state.sets[5])]);
  assert.equal(wanted({ state, library: { cards } }).size, all.size * 3);
  const both = ids(state.sets[2]).find((id) => ids(state.sets[5]).includes(id));
  tapped(state, both, T0 + 5);
  for (const age of [2, 5]) assert.equal(state.sets[age].cards.find((c) => c.id === both).at, T0 + 5);
  // Nobody has a tile for age 5 any more.
  visit(state, cards, 2, T0, random);
  visit(state, cards, 2, T0 + KEEP, random);
  assert.deepEqual(Object.keys(state.sets), ["2"]);
  assert.equal(wanted({ state, library: { cards } }).size, COUNT * 3);
  assert.equal(wanted({ state, library: null }).size, 0);
});

test("a clip that changed is another file, and the old one can go", () => {
  const list = many(12), state = blank();
  settle(state, cardsOf(list), 2, T0, dice());
  const before = wanted({ state, library: { cards: cardsOf(list) } });
  const after = wanted({ state, library: { cards: cardsOf(list.map((c, i) => (i ? c : { ...c, rev: "r2" }))) } });
  assert.deepEqual([...before].filter((u) => !after.has(u)), ["c0.mp4", "c0.jpg", "en/c0.m4a"].map((f) => `${LIBRARY}${f}?rev=r1`));
});

test("a clock that's wrong for a while throws nothing away", () => {
  const cards = cardsOf(many(60));
  const start = () => { const state = blank(); visit(state, cards, 2, T0, dice()); return state; };
  // A small computer starts in 1970 until it reaches the internet.
  let state = start();
  assert.equal(visit(state, cards, 2, 5000, dice()).length, 0);
  tapped(state, ids(state.sets[2])[0], advance(state, 9000));
  assert.equal(visit(state, cards, 2, T0 + DAY, dice()).length, 0);
  assert.equal(visit(state, cards, 2, T0 + KEEP, dice()).length, COUNT); // that tap counts as the last moment we were sure of
  // Years ahead for a moment, and then right again.
  state = start();
  assert.equal(visit(state, cards, 2, T0 + 4000 * DAY, dice()).length, 0);
  assert.equal(visit(state, cards, 2, T0 + 1000, dice()).length, 0);
  assert.equal(visit(state, cards, 2, T0 + 2 * DAY, dice()).length, 0);
  // After a day we believe that it's earlier, and a week counts again.
  let swaps = 0;
  for (let d = 2; d < 12; d++) swaps += visit(state, cards, 2, T0 + d * DAY, dice(d)).length;
  assert.equal(swaps, COUNT);
});

test("our own clock never goes back, whatever the screen's clock does", () => {
  const random = dice(5), state = blank();
  let before = 0;
  for (let i = 0, wall = T0; i < 5000; i++) {
    wall += (random() - 0.4) * (random() < 0.05 ? 1000 * DAY : DAY / 4);
    const now = advance(state, wall);
    assert.ok(now >= before && Number.isFinite(now));
    assert.ok(i === 0 || now - before <= 30 * DAY);
    before = now;
  }
});

test("months of a changing library, taps, two ages and a jumpy clock keep it whole", () => {
  for (let seed = 0; seed < 40; seed++) {
    const random = dice(seed);
    let list = [...many(30, [1, 4], "a"), ...many(20, [3, 6], "b")];
    let state = blank(), wall = T0;
    for (let step = 0; step < 400; step++) {
      wall += random() < 0.02 ? (random() - 0.5) * 400 * DAY : random() * DAY;
      if (random() < 0.05) list = list.filter(() => random() > 0.1);
      if (random() < 0.05) list = [...list, ...many(3, [1 + Math.floor(random() * 4), 6], `n${step}-`)];
      if (!list.length) list = many(1);
      const cards = cardsOf(list), age = random() < 0.5 ? 2 : 5;
      visit(state, cards, age, wall, random);
      const set = state.sets[age];
      unique(ids(set));
      assert.equal(set.cards.length, Math.min(COUNT, fitting(cards, age).cards.length));
      assert.ok(set.cards.every((k) => cards.some((c) => c.id === k.id) && k.at <= state.now));
      if (random() < 0.5) tapped(state, set.cards[0].id, state.now);
      state = JSON.parse(JSON.stringify(state)); // as it comes back from the screen
    }
  }
});

test("reads the library, and leaves out what it can't use", () => {
  const { cards } = understand({ version: 1, cards: [raw("good"), null, { id: "no-ages", words: { en: { name: "x" } } }, raw("no-english", [1, 2], { words: { pa: { name: "x" } } }),
    raw("elsewhere", [1, 2], { video: "https://example.com/x.mp4", still: "../../x.jpg", color: "red;}" })] });
  assert.deepEqual(cards.map((c) => c.id), ["good", "elsewhere"]);
  assert.equal(cards[0].video, `${LIBRARY}good.mp4?rev=r1`);
  assert.deepEqual([cards[1].video, cards[1].still, cards[1].color], [null, null, "#2a3340"]);
  for (const bad of [null, {}, { version: 1 }, { version: 1, cards: [] }, { version: 2, cards: [raw("x")] }]) assert.throws(() => understand(bad));
});

test("says the word in the language, or else in English", () => {
  const [card, food] = cardsOf([
    raw("cow", [1, 4], { words: { en: { name: "Cow", line: "Moo!", audio: "en/cow.m4a" }, pa: { name: "ਗਾਂ", say: "Gaan", audio: "pa/cow.m4a" } } }),
    raw("apple", [1, 4], { words: { en: { name: "Apple", sung: true } } }),
  ]);
  assert.deepEqual([wordFor(card, "pa").name, wordFor(card, "pa").english, wordFor(card, "pa").sung], ["ਗਾਂ", "Cow", false]);
  assert.equal(wordFor(card, "en").english, "");
  assert.deepEqual([wordFor(card, "fr").name, wordFor(card, "fr").audio], ["Cow", `${LIBRARY}en/cow.m4a?rev=r1`]);
  assert.deepEqual([wordFor(food, "pa").name, wordFor(food, "pa").sung, wordFor(food, "pa").english], ["Apple", true, ""]);
});

test("cards are laid out as big as they can be", () => {
  assert.deepEqual(arrange(12, 12, 18), { cols: 3, rows: 4 });
  assert.deepEqual(arrange(12, 20, 9), { cols: 6, rows: 2 });
  assert.deepEqual(arrange(1, 5, 5), { cols: 1, rows: 1 });
});

test("a tile of any size has pictures that are easy to hit, no empty places, and no odd shapes", () => {
  for (let w = 2; w <= 21; w++) for (let h = 2; h <= 20; h++) {
    const p = pictures(COUNT, w, h), size = `${w}x${h}: ${JSON.stringify(p)}`;
    assert.ok(p.cols * p.rows <= COUNT, size);
    assert.ok(p.side >= Math.min(w, h, 2.5) * 0.6, size); // next to each other in a tile of 3 by 2, say
    if (Math.min(w, h) >= 5) assert.ok(p.side >= 2.5, size);
    const shape = w / p.cols / (h / p.rows);
    assert.ok(shape >= 0.45 && shape <= 1.6, size);
    assert.equal(p.shape, "", size);
  }
});

test("low and wide is a row, tall and narrow a column, and all cards are there once they fit", () => {
  const shape = (n, w, h) => { const { cols, rows } = pictures(n, w, h); return `${cols}x${rows}`; };
  assert.equal(shape(12, 2, 2), "1x1");
  assert.equal(shape(12, 12, 2), "6x1");
  assert.equal(shape(12, 12, 3), "4x1");
  assert.equal(shape(12, 2, 12), "1x6");
  assert.equal(shape(12, 6, 6), "2x2");
  assert.equal(shape(12, 12, 20), "3x4");
  assert.equal(shape(12, 21, 12), "6x2");
});

test("one card in a long tile keeps its shape, and its word gets the rest", () => {
  assert.equal(pictures(1, 12, 2).shape, "beside");
  assert.equal(pictures(1, 2, 12).shape, "below");
  assert.equal(pictures(1, 6, 6).shape, "");
  assert.equal(pictures(1, 3, 2).shape, "", "no room for a word next to it");
});
