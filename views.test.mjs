// Which groups and cards there are, which language, what stays on a screen, and how covers are laid out. Run with: node --test
import assert from "node:assert/strict";
import { test } from "node:test";
import { KEEP, LIBRARY, LIMIT, beside, complete, dropOldest, groupsFor, languagesIn, layout, learned, short, speaks, tidy, understand, usable, wanted, wordFor } from "./views.js";

const NOW = Date.UTC(2027, 0, 1), DAY = 86_400_000;
const EN = { id: "en", name: "English" }, PA = { id: "pa", name: "ਪੰਜਾਬੀ" }, FR = { id: "fr", name: "Français" };
const set = (id, more = {}) => ({ id, cover: `covers/${id}.jpg`, words: { en: { name: id } }, ...more });
const card = (id, ages = [1, 4], more = {}) => ({
  id, set: id.split("/")[0], ages, emoji: "x", color: "#112233", video: `${id}.mp4`, still: `${id}.jpg`, bytes: 4e6, rev: "r1",
  words: { en: { name: id, audio: `en/${id}.m4a` } }, ...more,
});
const library = (sets, cards, more = {}) => understand({ version: 1, languages: [EN, PA], sets: sets.map((s) => (typeof s === "string" ? set(s) : s)), cards, ...more });
const shape = (groups) => groups.map((g) => `${g.id}: ${g.cards.map((c) => c.id.split("/")[1]).join(" ")}`);

test("groups are in the library's order, with all their cards", () => {
  const l = library(["farm", "sea", "empty"], [card("sea/crab", [3, 6]), card("farm/cow"), card("sea/fish"), card("farm/hen", [8, 9])]);
  assert.deepEqual(shape(groupsFor(l, null).groups), ["farm: cow hen", "sea: crab fish"]);
  assert.equal(groupsFor(l, null).none, false);
});

test("an age leaves out other cards, and groups that have none for it", () => {
  const l = library(["farm", "sea"], [card("farm/cow", [1, 4]), card("farm/hen", [2, 5]), card("sea/crab", [3, 6])]);
  assert.deepEqual(shape(groupsFor(l, 1).groups), ["farm: cow"]);
  assert.deepEqual(shape(groupsFor(l, 3).groups), ["farm: cow hen", "sea: crab"]);
  assert.deepEqual(shape(groupsFor(l, 6).groups), ["sea: crab"]);
});

test("nothing at all for an age: the closest, and it says so", () => {
  const l = library(["farm", "sea"], [card("farm/cow", [2, 4]), card("sea/crab", [3, 6])]);
  assert.deepEqual([shape(groupsFor(l, 9).groups), groupsFor(l, 9).none], [["sea: crab"], true]);
  assert.deepEqual([shape(groupsFor(l, 1).groups), groupsFor(l, 1).none], [["farm: cow"], true]);
  assert.equal(groupsFor(l, 5).none, false);
});

test("reads the library, and leaves out what it can't use", () => {
  const l = library(["a", null, { id: "no-name", words: {} }], [card("a/good"), null, card("b/no-set"), { id: "a/no-ages", set: "a", words: { en: { name: "x" } } }, card("a/no-english", [1, 2], { words: { pa: { name: "x" } } }),
    card("a/elsewhere", [1, 2], { video: "https://example.com/x.mp4", still: "../../x.jpg", color: "red;}" })], { languages: [EN, null, { id: "x" }] });
  assert.deepEqual(l.cards.map((c) => c.id), ["a/good", "a/elsewhere"]);
  assert.deepEqual([l.sets.map((s) => s.id), l.languages], [["a"], [EN]]);
  assert.equal(l.cards[0].video, `${LIBRARY}a/good.mp4?rev=r1`);
  assert.equal(l.sets[0].cover, `${LIBRARY}covers/a.jpg?rev=`);
  assert.deepEqual([l.cards[1].video, l.cards[1].still, l.cards[1].color], [null, null, "#2a3340"]);
  for (const bad of [null, {}, { version: 1 }, { version: 1, sets: [set("a")], cards: [] }, { version: 1, cards: [card("a/x")] }, { version: 2, sets: [set("a")], cards: [card("a/x")] }]) assert.throws(() => understand(bad));
});

test("says the word in the language, or else in English", () => {
  const { cards } = library(["a"], [card("a/cow", [1, 4], { words: { en: { name: "Cow", line: "Moo!", audio: "en/cow.m4a" }, pa: { name: "ਗਾਂ", say: "Gaan", audio: "pa/cow.m4a" } } }), card("a/apple", [1, 4], { words: { en: { name: "Apple", sung: true } } })]);
  assert.deepEqual([wordFor(cards[0], "pa").name, wordFor(cards[0], "pa").say, wordFor(cards[0], "pa").sung], ["ਗਾਂ", "Gaan", false]);
  assert.deepEqual([wordFor(cards[0], "fr").name, wordFor(cards[0], "fr").audio], ["Cow", `${LIBRARY}en/cow.m4a?rev=r1`]);
  assert.deepEqual([wordFor(cards[1], "pa").name, wordFor(cards[1], "pa").sung], ["Apple", true]);
});

test("a cover has English and one other language", () => {
  const words = { en: { name: "Birds" }, pa: { name: "ਪੰਛੀ" }, fr: { name: "Oiseaux" } };
  assert.deepEqual(beside({ words }, "en"), { language: "pa", name: "ਪੰਛੀ" });
  assert.deepEqual(beside({ words }, "fr"), { language: "fr", name: "Oiseaux" });
  assert.deepEqual(beside({ words }, "es"), { language: "pa", name: "ਪੰਛੀ" });
  assert.equal(beside({ words: { en: { name: "Birds" } } }, "pa"), null);
});

test("the switch goes round the languages a group has", () => {
  const cards = [{ words: { en: {} } }, { words: { en: {}, fr: {} } }];
  assert.deepEqual(languagesIn({ cards }, [EN, PA, FR]), [EN, FR]);
  assert.deepEqual(languagesIn({ cards: cards.slice(0, 1) }, [EN, PA, FR]), [EN]); // and with one there's no switch
  assert.deepEqual([EN, PA, FR].map(short), ["EN", "ਪੰ", "FR"]);
});

test("the switch counts until the setting is changed", () => {
  const notes = {};
  assert.equal(speaks(notes, "en"), "en");
  notes.language = { chosen: "pa", setting: "en" }; // pressed
  assert.equal(speaks(notes, "en"), "pa");
  assert.equal(speaks(notes, "pa"), "pa"); // changed, so the choice is forgotten
  assert.equal(speaks(notes, "en"), "en");
  notes.language = { chosen: "en", setting: "pa" };
  assert.equal(speaks(notes, "pa"), "en");
  assert.equal(speaks(notes, "fr"), "fr");
});

const opened = (l, times) => ({ version: 2, library: l, opened: { ...times } });

test("only covers and the groups that were opened stay", () => {
  const l = library(["a", "b"], [card("a/1"), card("b/1", [1, 4], { words: { en: { name: "x", audio: "x.m4a", story: "y.m4a" }, pa: { name: "x", audio: "z.m4a" } } })]);
  const files = [...wanted(opened(l, { b: NOW }))].map((u) => u.slice(LIBRARY.length).split("?")[0]).sort();
  assert.deepEqual(files, ["b/1.jpg", "b/1.mp4", "covers/a.jpg", "covers/b.jpg", "x.m4a", "y.m4a", "z.m4a"]);
});

test("a clip that changed is another file, and the old one can go", () => {
  const at = (rev) => wanted(opened(library(["a"], [card("a/1", [1, 4], { rev })]), { a: NOW }));
  assert.deepEqual([...at("r1")].filter((u) => !at("r2").has(u)).map((u) => u.slice(LIBRARY.length)), ["a/1.jpg?rev=r1", "en/a/1.m4a?rev=r1", "a/1.mp4?rev=r1"]);
});

test("a group goes 30 days after it was opened, or when the library doesn't have it any more", () => {
  const notes = opened(library(["a", "b"], [card("a/1"), card("b/1")]), { a: NOW - KEEP, b: NOW - KEEP + 1, gone: NOW });
  tidy(notes, NOW);
  assert.deepEqual(notes.opened, { b: NOW - KEEP + 1 });
});

test("the groups opened last stay when there are too many, and the last one always does", () => {
  const big = (id) => card(`${id}/1`, [1, 4], { bytes: LIMIT * 0.4 });
  const l = library(["a", "b", "c", "huge"], [big("a"), big("b"), big("c"), card("huge/1", [1, 4], { bytes: LIMIT * 2 })]);
  const notes = opened(l, { a: NOW - 1, b: NOW - 3, c: NOW - 2 });
  tidy(notes);
  assert.deepEqual(Object.keys(notes.opened).sort(), ["a", "c"]);
  notes.opened.huge = NOW;
  tidy(notes);
  assert.deepEqual(Object.keys(notes.opened), ["huge"]);
});

test("a clock that was ahead doesn't keep a group forever, and without a sure clock nothing is too old", () => {
  const notes = opened(library(["a", "b"], [card("a/1"), card("b/1")]), { a: NOW + 4000 * DAY, b: NOW - 400 * DAY });
  tidy(notes);
  assert.equal(Object.keys(notes.opened).length, 2);
  tidy(notes, NOW);
  assert.deepEqual(notes.opened, { a: NOW });
});

test("on a full screen the group opened longest ago makes room, but never the last one", () => {
  const notes = { opened: { a: 2, b: 1, c: 3 } };
  assert.equal(dropOldest(notes), true);
  assert.deepEqual(notes.opened, { a: 2, c: 3 });
  assert.equal(dropOldest(notes), true);
  assert.equal(dropOldest(notes), false);
  assert.deepEqual(notes.opened, { c: 3 });
  assert.equal(dropOldest({ opened: {} }), false);
});

test("a screen from 1.x keeps the groups of its cards and whether there's sound", () => {
  const old = { library: { at: 1, cards: [] }, state: { version: 1, now: 5, sound: false, sets: { 2: { seen: 1, cards: [{ id: "a/1", at: 1 }, { id: "gone/1", at: 1 }] }, 5: { seen: 1, cards: [{ id: "c/1", at: 1 }] } } } };
  const notes = JSON.parse(JSON.stringify(usable(old))); // as it's saved in between
  assert.deepEqual([notes.version, notes.sound, notes.library, notes.opened], [2, false, null, {}]);
  learned(notes, library(["a", "b", "c"], [card("a/1"), card("b/1"), card("c/1")]), NOW);
  assert.deepEqual(notes.opened, { a: NOW, c: NOW });
  assert.equal(usable(notes), notes);
  assert.equal(notes.before, undefined);
  for (const nothing of [null, undefined, {}, { state: { version: 7 } }]) assert.deepEqual(usable(nothing).opened, {});
});

test("a tile of any size has covers that are easy to hit, about their own shape, and no empty places", () => {
  for (const n of [1, 2, 3, 5, 8, 13, 30]) for (let w = 2; w <= 21; w++) for (let h = 2; h <= 20; h++) {
    const { rows, side } = layout(n, w - 0.3, h - 0.3), k = rows.reduce((a, b) => a + b), at = `${n} in ${w}x${h}: ${rows}`;
    assert.ok(k >= 1 && k <= n && rows.every((r) => r >= 1) && rows[0] - rows.at(-1) <= 1, at);
    assert.ok(side >= 1.3, at);
    if (n >= 8 && Math.min(w, h) >= 4) for (const r of rows) {
      const ratio = (w - 0.3) / r / ((h - 0.3) / rows.length);
      assert.ok(ratio > 0.8 && ratio < 2.4, `${at}, ${ratio}`);
    }
  }
});

test("all eight groups are there from about 6 by 6, and the page has all of any number", () => {
  const rows = (...a) => layout(...a).rows.join(" ");
  assert.equal(rows(8, 1.7, 1.7), "1");
  assert.equal(rows(8, 5.7, 5.7), "3 3 2");
  assert.equal(rows(8, 5.7, 7.7), "2 2 2 2");
  assert.equal(rows(8, 11.7, 3.7), "4 4");
  assert.equal(rows(8, 11.7, 17), "2 2 2 2");
  for (let n = 1; n < 60; n++) assert.equal(layout(n, 11.7, 17, true).rows.reduce((a, b) => a + b), n);
});

test("a video needs the internet until everything from where it is up to its end is here", () => {
  const at = (currentTime, ...parts) => complete({ currentTime, duration: 10.04, buffered: { length: parts.length, start: (i) => parts[i][0], end: (i) => parts[i][1] } });
  assert.equal(at(0), false);
  assert.equal(at(0, [0, 4]), false);
  assert.equal(at(0, [0, 10]), true); // sound and picture don't end at exactly the same moment
  assert.equal(at(6, [0, 2], [5.9, 10.04]), true); // went on halfway, after the page was drawn again
  assert.equal(at(3, [0, 4], [5, 10.04]), false);
  assert.equal(at(3, [3.05, 10.04]), true);
  assert.equal(complete({ currentTime: 0, duration: NaN, buffered: { length: 0 } }), false); // nothing has arrived
});
