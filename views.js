// The views: a tile with big pictures, and a full page that plays their videos.
//
//   1. Choosing    which cards, how long they stay, what replaces them. Plain functions, tested in views.test.mjs
//   2. Keeping     where files and notes stay on this screen, and getting each file once
//   3. Tending     fetches what's missing in the background, and swaps cards nobody opens
//   4. Drawing     the tile, the page and its player
//   5. Built in    a few small pictures, for before the internet is there and for choosing between views

export const LIBRARY = "https://atamsingh.github.io/family-frame-learn-library/";

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const COUNT = 12; // cards at a time, for each age
export const KEEP = 7 * DAY; // how long a card stays when nobody opens it
const ENOUGH = 8; // with fewer cards than this for an age, the closest ages help out

// ---------------------------------------------------------------- 1. Choosing

/** Takes what we use from library.json, with full addresses. Throws when there's nothing in it we can use. */
export function understand(json) {
  if (json?.version !== 1) throw new Error(`The library is version ${json?.version}, and this module reads version 1.`);
  const text = (v) => (typeof v === "string" ? v : "");
  // `rev` goes in the address: a clip that changed is then another file, for us and for every cache on the way.
  const address = (path, rev) => {
    if (typeof path !== "string" || !path) return null;
    const { href } = new URL(`${path}?rev=${encodeURIComponent(rev ?? "")}`, LIBRARY);
    return href.startsWith(LIBRARY) ? href : null;
  };
  const cards = (Array.isArray(json.cards) ? json.cards : []).flatMap((c) => {
    const [from, to] = Array.isArray(c?.ages) ? c.ages : [];
    if (typeof c?.id !== "string" || !Number.isFinite(from) || !Number.isFinite(to) || !text(c.words?.en?.name)) return [];
    const words = Object.fromEntries(Object.entries(c.words).filter(([, w]) => text(w?.name)).map(([language, w]) => [language, {
      name: w.name, say: text(w.say), line: text(w.line), sung: w.sung === true, audio: address(w.audio, c.rev), story: address(w.story, c.rev),
    }]));
    return [{
      id: c.id, ages: [from, to], emoji: text(c.emoji), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#2a3340",
      video: address(c.video, c.rev), still: address(c.still, c.rev), bytes: Number(c.bytes) || 5e6, words,
    }];
  });
  if (!cards.length) throw new Error("The library has no cards.");
  return { cards };
}

/** A card's word in a language, or the English one if it has none. `english` is the meaning, when that's worth adding. */
export function wordFor(card, language) {
  const own = card.words[language];
  return own ? { ...own, english: language === "en" ? "" : card.words.en.name } : { ...card.words.en, english: "" };
}

/** The cards for an age. When there are only a few, the closest ones are added; `none` means that they're all from another age. */
export function fitting(cards, age) {
  const off = (c) => Math.max(c.ages[0] - age, age - c.ages[1], 0);
  const exact = cards.filter((c) => off(c) === 0);
  let found = exact;
  for (const distance of [...new Set(cards.map(off))].sort((a, b) => a - b)) {
    if (found.length >= ENOUGH) break;
    if (distance) found = [...found, ...cards.filter((c) => off(c) === distance)];
  }
  return { cards: found, none: !exact.length };
}

/**
 * What this screen remembers. `now` is a clock of its own that only goes forward, because a screen's clock can be wrong for a
 * while: until it reaches the internet, say. `wall` is what the screen's clock said last.
 */
export const blank = () => ({ version: 1, now: 0, wall: 0, sets: {} });

/** Moves our own clock along with the screen's, and doesn't believe it when it jumps. */
export function advance(state, wall) {
  const gap = wall - state.wall;
  if (!state.wall) state.now = wall;
  else if (gap < 0) {
    // It went back. Wait for it to recover; after a day, this is the time.
    if (state.back === undefined || wall < state.back) state.back = wall;
    if (wall - state.back < DAY) return state.now;
    state.now += DAY;
  } else state.now += gap > 30 * DAY ? DAY : gap; // switched off for a month, or a wrong clock? Either way, nobody could tap
  delete state.back;
  state.wall = wall;
  return state.now;
}

const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];

/** One card to add: any that was never here, or else one of those that left longest ago. */
function another(cards, left, random) {
  const never = cards.filter((c) => left[c.id] === undefined);
  if (never.length) return pick(never, random);
  const oldest = [...cards].sort((a, b) => left[a.id] - left[b.id]);
  return pick(oldest.slice(0, Math.ceil(oldest.length / 3)), random);
}

/** Gets the set for an age in order: makes it, takes out cards the library no longer has for it, and fills the gaps. */
export function settle(state, cards, age, now, random = Math.random) {
  for (const [other, s] of Object.entries(state.sets)) if (other !== String(age) && now - s.seen >= KEEP) delete state.sets[other]; // no tile has this age any more
  const set = (state.sets[age] ??= { seen: now, cards: [], left: {} });
  set.seen = now;
  const pool = fitting(cards, age).cards;
  const known = new Set(pool.map((c) => c.id));
  for (const id of Object.keys(set.left)) if (!known.has(id)) delete set.left[id];
  const size = Math.min(COUNT, pool.length);
  const add = () => {
    const card = another(pool.filter((c) => !set.cards.some((k) => k?.id === c.id)), set.left, random);
    return card ? { id: card.id, at: now } : null;
  };
  // A gap is filled where it is, so the other cards don't move.
  set.cards = set.cards.map((k) => (known.has(k.id) ? k : null));
  set.cards = set.cards.map((k, i) => k ?? (set.cards[i] = add())).filter(Boolean).slice(0, size);
  while (set.cards.length < size) set.cards.push(add());
  return set;
}

const expired = (set, now) => set.cards.filter((k) => now - k.at >= KEEP).sort((a, b) => a.at - b.at);

/**
 * Throws away the card that nobody opened for longest, if that's a week, and puts a new one in its place. Without a card to
 * put there it stays: one that left less than a week ago isn't new. Otherwise a small set would go round and round, and
 * download all the time.
 */
export function swap(state, cards, age, now, random = Math.random) {
  const set = state.sets[age];
  const old = set && expired(set, now)[0];
  if (!old) return null;
  const here = new Set(set.cards.map((k) => k.id));
  const card = another(fitting(cards, age).cards.filter((c) => !here.has(c.id) && !(now - set.left[c.id] < KEEP)), set.left, random);
  if (!card) return null;
  set.left[old.id] = now;
  set.cards[set.cards.indexOf(old)] = { id: card.id, at: now };
  return { out: old.id, in: card.id };
}

/** Someone opened or chose a card. It stays another week, in every set that has it. */
export function tapped(state, id, now) {
  for (const set of Object.values(state.sets)) for (const k of set.cards) if (k.id === id) k.at = now;
}

/** The addresses of all files that should stay: what the cards in any set need. Everything else can go. */
export function wanted({ state, library }) {
  const ids = new Set(Object.values(state.sets).flatMap((s) => s.cards.map((k) => k.id)));
  return new Set((library?.cards ?? []).filter((c) => ids.has(c.id)).flatMap((c) => [c.video, c.still, ...Object.values(c.words).flatMap((w) => [w.audio, w.story])]).filter(Boolean));
}

const EASY = 2.5; // cells: a picture that's easy to see and to hit

/**
 * Rows and columns for a tile that's `width` by `height` cells, with `n` cards to choose from. Pictures that are easy to hit come first,
 * then as many of them as there's room for, and then the shape that shows most of them. A tile never has empty places: cards that don't fit
 * get their turn later. The stills are tall, with what matters in a square in the middle, so other shapes than about that are for when
 * there's no other way.
 */
export function pictures(n, width, height) {
  let best;
  for (let rows = 1; rows <= n; rows++) for (let cols = 1; cols * rows <= n; cols++) {
    const w = width / cols, h = height / rows, side = Math.min(w, h);
    const odd = Math.max(w / h / 1.3, h / w / 2, 1);
    const score = [-odd, Math.min(side, EASY), cols * rows, Math.min(w, h * 0.85)];
    const differs = best && score.findIndex((v, i) => Math.abs(v - best.score[i]) > 1e-6);
    if (!best || (differs >= 0 && score[differs] > best.score[differs])) best = { cols, rows, w, h, score };
  }
  const { cols, rows, w, h } = best;
  return { cols, rows, side: Math.min(w, h), shape: w > h * 1.6 && w > h + 1.3 ? "beside" : h > w * 2.4 ? "below" : "" };
}

/** Rows and columns for `n` cards in a space, with the cards as big as they can be. */
export function arrange(n, width, height) {
  let best = { cols: 1, rows: n, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols), size = Math.min(width / cols, (height / rows) * 0.7);
    if (size > best.size) best = { cols, rows, size };
  }
  return { cols: best.cols, rows: best.rows };
}

// ---------------------------------------------------------------- 2. Keeping

/*
 * Everything stays on the screen it's for: the files, and the notes about which cards are here and when they were last
 * opened. Together, because one without the other is no use. In the browser's cache, which the frame clears when the module is
 * removed. On a plain http address there is no cache, so there it's a database in the browser. Without either, as in some private
 * windows, a few files stay in memory and nothing is fetched ahead.
 *
 * Several windows can share these, so `change` and `once` make them wait for each other.
 */
const NAME = "module:learn:cards";
const NOTES = `${LIBRARY}notes-of-this-screen`; // the cache wants an address. Nothing is ever fetched from it

const usable = (notes) => (notes?.state?.version === 1 ? notes : { state: blank(), library: null });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function inCache() {
  if (!globalThis.caches || !navigator.locks) throw new Error("no cache here");
  const cache = () => caches.open(NAME); // each time: removing the module throws it away while we're running
  const read = async () => usable(await (await cache()).match(NOTES).then((r) => r?.json()).catch(() => null));
  const alone = (name, job) => navigator.locks.request(`module:learn:${name}`, job);
  const files = async () => (await (await cache()).keys()).map((r) => r.url).filter((u) => u !== NOTES);
  return {
    keeps: true, read, files, once: alone,
    change: (job) => alone("notes", async () => {
      const notes = await read();
      const result = job(notes);
      await (await cache()).put(NOTES, new Response(JSON.stringify(notes)));
      return result;
    }),
    get: async (url) => (await (await cache()).match(url))?.blob(),
    put: async (url, blob) => (await cache()).put(url, new Response(blob, { headers: { "content-type": blob.type } })),
    sweep: () => alone("notes", async () => {
      const stay = wanted(await read()), open = await cache();
      for (const url of await files()) if (!stay.has(url)) await open.delete(url);
    }),
  };
}

async function inDatabase() {
  const db = await new Promise((done, fail) => {
    const asked = indexedDB.open(NAME, 1);
    asked.onupgradeneeded = () => ["files", "notes"].forEach((name) => asked.result.createObjectStore(name));
    asked.onsuccess = () => done(asked.result);
    asked.onerror = asked.onblocked = () => fail(asked.error ?? new Error("database blocked"));
  });
  db.onversionchange = () => { db.close(); opened = null; };
  db.onclose = () => { opened = null; };
  /** One transaction. Other windows wait until it's done, and it either happens completely or not at all. */
  const run = (mode, job) => new Promise((done, fail) => {
    const t = db.transaction(["files", "notes"], mode);
    let result;
    t.oncomplete = () => done(result);
    t.onabort = () => fail(t.error ?? new Error("not saved"));
    job(t.objectStore("files"), t.objectStore("notes"), (r) => { result = r; });
  });
  const LEASE = 90 * SECOND;
  /** Without locks, who's busy is written down. It runs out by itself, for a window that was closed halfway. */
  const claim = (name) => run("readwrite", (_, notes, answer) => {
    notes.get(name).onsuccess = ({ target }) => {
      const left = target.result - Date.now();
      if (left > 0 && left <= LEASE) return answer(false);
      notes.put(Date.now() + LEASE, name);
      answer(true);
    };
  });
  return {
    keeps: true,
    read: async () => usable(await run("readonly", (_, notes, answer) => { notes.get("all").onsuccess = (e) => answer(e.target.result); })),
    change: (job) => run("readwrite", (_, notes, answer) => {
      notes.get("all").onsuccess = ({ target }) => {
        const all = usable(target.result);
        answer(job(all));
        notes.put(all, "all");
      };
    }),
    files: () => run("readonly", (files, _, answer) => { files.getAllKeys().onsuccess = (e) => answer(e.target.result); }),
    get: (url) => run("readonly", (files, _, answer) => { files.get(url).onsuccess = (e) => answer(e.target.result); }),
    put: (url, blob) => run("readwrite", (files) => { files.put(blob, url); }),
    sweep: () => run("readwrite", (files, notes) => {
      notes.get("all").onsuccess = ({ target }) => {
        const stay = wanted(usable(target.result));
        files.getAllKeys().onsuccess = (e) => e.target.result.forEach((url) => stay.has(url) || files.delete(url));
      };
    }),
    once: async (name, job) => {
      const key = `busy ${name}`;
      while (!(await claim(key))) await sleep(500);
      const beat = setInterval(() => run("readwrite", (_, notes) => { notes.put(Date.now() + LEASE, key); }).catch(() => {}), LEASE / 4);
      try {
        return await job();
      } finally {
        clearInterval(beat);
        await run("readwrite", (_, notes) => { notes.delete(key); }).catch(() => {});
      }
    },
  };
}

/** Nothing can be saved. `before` is where files were read from until now, if that still works. */
function inMemory(notes = usable(null), before = null) {
  return {
    keeps: false,
    read: async () => notes,
    change: async (job) => job(notes),
    files: async () => [...spare.keys()],
    get: async (url) => before?.get(url),
    put: async (url, blob) => remember(url, blob),
    sweep: async () => {},
    once: (_, job) => job(),
  };
}

/** Files that couldn't be saved, for as long as they fit in 24 MB. */
const spare = new Map();
function remember(url, blob) {
  spare.delete(url);
  spare.set(url, blob);
  let size = [...spare.values()].reduce((sum, b) => sum + b.size, 0);
  for (const [old, b] of spare) {
    if (size <= 24e6 || old === url) break;
    spare.delete(old);
    size -= b.size;
  }
}

let opened = null;
const store = () => (opened ??= (async () => {
  for (const open of [inCache, inDatabase]) {
    try {
      const s = await open();
      await s.change((notes) => advance(notes.state, Date.now())); // is there room for even this?
      return s;
    } catch { /* the next one, then */ }
  }
  return inMemory();
})());

/** Reads the notes, lets `job(notes, now)` change them, and saves them. */
async function change(job) {
  const work = (notes) => job(notes, advance(notes.state, Date.now()));
  const s = await store();
  try {
    return await s.change(work);
  } catch (e) {
    console.warn("learn: can't save on this screen, so carrying on without.", e);
    const notes = usable(await s.read().catch(() => null));
    opened = Promise.resolve(inMemory(notes, s));
    return work(notes);
  }
}

/** Whether this browser can play the library's videos. If not, there's no point in fetching them. */
let plays;
const canPlay = () => (plays ??= document.createElement("video").canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"') !== "");

async function request(url, patience, cache) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), patience);
  try {
    const r = await fetch(url, { signal: stop.signal, credentials: "omit", cache });
    if (!r.ok) throw Object.assign(new Error(`${r.status} for ${url}`), { gone: r.status === 404 || r.status === 410 });
    return await r.blob(); // inside the try, so a download that stops halfway fails here
  } finally {
    clearTimeout(timer);
  }
}

const coming = new Map(); // address -> promise, so two tiles never fetch the same file twice
const failed = new Map(); // address -> { times, until, gone }, to leave a file that fails alone for longer each time

/** A file from this screen, or else from the library: then it's saved for next time. `null` if it can't be had now. */
function file(url) {
  if (!url) return Promise.resolve(null);
  if (!coming.has(url)) {
    const saved = async (s) => (await s.get(url).catch(() => null)) ?? spare.get(url);
    coming.set(url, store()
      .then(async (s) => (await saved(s)) ?? s.once(url, async () => (await saved(s)) ?? download(s, url)))
      .catch((e) => (console.warn("learn:", e.message), null))
      .finally(() => coming.delete(url)));
  }
  return coming.get(url);
}

async function download(s, url) {
  const before = failed.get(url);
  if (before && performance.now() < before.until) return null;
  let blob;
  const { state } = await s.read();
  const saves = s.keeps && !isFull(state);
  try {
    // What we save ourselves needn't be in the browser's own cache as well. What we can't save should be.
    blob = await request(url, 4 * MINUTE, saves ? "no-store" : "default");
  } catch (e) {
    const times = (before?.times ?? 0) + 1;
    failed.set(url, { times, gone: e.gone, until: performance.now() + (e.gone ? HOUR : Math.min(MINUTE * 4 ** (times - 1), DAY)) });
    throw e;
  }
  failed.delete(url);
  if (!watching.size && performance.now() - alone > 5 * SECOND) return blob; // removed meanwhile: leave nothing behind
  try {
    if (!saves) throw new Error("no room");
    await s.put(url, blob);
  } catch (e) {
    remember(url, blob);
    // Written down, so a reload doesn't fetch everything again only to find that it still doesn't fit.
    if (saves) await change((notes, now) => { notes.state.full = now; });
  }
  return blob;
}

/** For a day after something didn't fit, nothing is fetched ahead. */
const isFull = (state) => state.full !== undefined && state.now - state.full < DAY;

/** Some browsers always say there's plenty, so `isFull` has the last word. */
async function room(bytes) {
  const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) ?? {};
  return !quota || quota - usage > bytes + 50e6;
}

let unreachable = false; // the last time we tried

/** Reads the library again if the copy on this screen is older than `age`. Tells whether it's newer now. */
async function readLibrary(age) {
  const s = await store();
  const recent = async () => {
    const passed = Date.now() - ((await s.read()).library?.at ?? -Infinity);
    return passed >= 0 && passed < age;
  };
  if (await recent()) return true;
  return s.once("library", async () => {
    if (await recent()) return true;
    try {
      const { cards } = understand(JSON.parse(await (await request(`${LIBRARY}library.json`, 20 * SECOND, "no-cache")).text()));
      await change((notes) => { notes.library = { at: Date.now(), cards }; });
      unreachable = false;
      return true;
    } catch (e) {
      console.warn("learn: can't read the library.", e.message);
      unreachable = true;
      return false;
    }
  });
}

// ---------------------------------------------------------------- 3. Tending

const watching = new Set(); // the views on this wall: { age, language, since, tell }, and `moment`: how long it has to be there before we fetch
let alone = 0; // when the last one left
let playing = 0; // open pages. Cards don't change under a child's nose
let tending = false, tendAgain = false, tries = 0, timer;

/** A view says what it shows, and hears when there's something new. Returns how to stop. */
function watch(view) {
  view.since = performance.now();
  if (!watching.size) addEventListener("online", backOnline);
  watching.add(view);
  tend();
  return () => {
    watching.delete(view);
    if (watching.size) return;
    alone = performance.now();
    clearTimeout(timer);
    removeEventListener("online", backOnline);
  };
}
const tell = () => watching.forEach((view) => view.tell());
function backOnline() {
  failed.clear();
  tries = 0;
  tend();
}

/** Makes sure that every view has what it needs. Runs by itself: soon after a problem, otherwise once an hour. */
async function tend() {
  if (tending) return void (tendAgain = true);
  tending = true;
  let again = HOUR;
  const done = new Set();
  for (const view of [...watching]) {
    const key = `${view.age} ${view.language}`;
    if (done.has(key)) continue;
    done.add(key);
    again = Math.min(again, await tendTo(view).catch((e) => (console.warn("learn:", e), 5 * MINUTE)));
  }
  tending = false;
  clearTimeout(timer);
  if (watching.size) timer = setTimeout(tend, tendAgain ? 0 : again);
  tendAgain = false;
}

/** Returns how long to wait before looking again. */
async function tendTo({ age, language, since, moment = 0 }) {
  // Someone who drags a tile's corner in the builder makes a new one for every size on the way.
  const young = moment - (performance.now() - since);
  if (young > 0) return young;
  const s = await store();
  const place = async () => {
    if (!(await change(({ state, library }, now) => library && settle(state, library.cards, age, now)))) return;
    await s.sweep();
    tell();
  };
  await place(); // with what's here, before asking the internet
  if (await readLibrary(6 * HOUR)) tries = 0;
  await place();
  tell();
  for (;;) {
    const { state, library } = await (await store()).read();
    if (!library) return Math.min(15 * SECOND * 2 ** tries++, 2 * MINUTE);
    const ids = new Set(state.sets[age]?.cards.map((k) => k.id));
    const cards = library.cards.filter((c) => ids.has(c.id));
    const have = new Set(await s.files());
    let problems = 0;
    const get = async (url) => {
      if (!url || have.has(url) || (await file(url)) || failed.get(url)?.gone) return;
      problems++;
    };
    const soon = 5 * MINUTE;

    // The small ones first: pictures, then voices.
    for (const url of [...cards.map((c) => c.still), ...cards.flatMap((c) => [wordFor(c, language).audio, wordFor(c, language).story])]) {
      if (![...watching].some((v) => v.age === age)) return HOUR;
      await get(url);
      if (problems > 1) return soon;
    }
    tell();
    if ((await store()).keeps && !isFull(state) && canPlay()) {
      // A set is 50 MB. Someone may only be trying out ages in Settings, or looking at the wall on a phone for a moment.
      const early = MINUTE - (performance.now() - since);
      if (early > 0) return early;
      for (const c of cards) {
        if (![...watching].some((v) => v.age === age)) return HOUR;
        if (!c.video || have.has(c.video)) continue;
        if (isFull((await s.read()).state) || !(await room(c.bytes))) break; // looked at each time: the last one may not have fitted
        await get(c.video);
        if (problems > 1) return soon;
      }
    }

    // Then the cards nobody opened, one at a time, and only when a new one can be had.
    if (problems || playing) return soon;
    if (!(await change(({ state: st }, now) => expired(st.sets[age] ?? { cards: [] }, now).length))) return HOUR;
    if (!(await readLibrary(10 * MINUTE))) return soon;
    if (!(await change(({ state: st, library: l }, now) => swap(st, l.cards, age, now)))) return HOUR;
    await s.sweep();
    tell();
  }
}

/** The cards for an age as they are now, or `null` when this screen never reached the library. */
async function current(age) {
  const { state, library } = await (await store()).read();
  const cards = library && state.sets[age]?.cards.map((k) => library.cards.find((c) => c.id === k.id)).filter(Boolean);
  return cards?.length ? { cards, none: fitting(library.cards, age).none } : null;
}

const chose = (card) => change((notes, now) => tapped(notes.state, card.id, now)).catch((e) => console.warn("learn:", e));

// ---------------------------------------------------------------- 4. Drawing

const css = `
  button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  [hidden] { display: none !important; }
  .tile, .page { height: 100%; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }

  /* A card: the picture, or its emoji on its colour until there is one */
  .cards { font-size: calc(var(--cell) * .3); display: grid; gap: .5em; grid-template: repeat(var(--rows), minmax(0, 1fr)) / repeat(var(--cols), minmax(0, 1fr)); min-height: 0; }
  .card { position: relative; min-width: 0; padding: 0; border: 0; border-radius: calc(var(--radius) * .6); overflow: hidden; display: grid; container-type: size; color: #fff; }
  .card:active { scale: .97; }
  .face { position: absolute; inset: 0; display: grid; place-items: center; }
  .face span { font-size: 4em; font-size: min(50cqw, 50cqh); line-height: 1; }
  .face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 45%; animation: come .5s; }
  .card b { position: relative; align-self: end; width: 100%; padding: 1.6em .4em .35em; font: 700 1.5em/1.25 var(--font-display); text-align: center; overflow: hidden;
    background: linear-gradient(transparent, rgb(0 0 0 / .7)); text-shadow: 0 1px 3px rgb(0 0 0 / .6); }
  @keyframes come { from { opacity: 0; } }

  .tile { padding: .5em; display: flex; flex-direction: column; gap: .3em; }
  .tile .cards { flex: 1; }
  .tile .face img { object-position: 50% 40%; } /* nearly square, so a little higher, or heads go missing */
  .tile .note.wide { font-size: max(1em, 9px); }
  .tile .card b { padding-top: 1em; }
  /* Few cards in a long tile: the picture keeps its shape, and the word gets the rest */
  .beside .face { right: auto; width: 100cqh; }
  .below .face { bottom: auto; height: 177cqw; }
  .tile .beside b, .tile .below b { padding: .2em; background: none; line-height: 1.15; }
  .tile .beside b { align-self: center; width: auto; margin-left: 100cqh; }
  .tile .below b { align-self: center; margin-top: 177cqw; }
  .note { margin: 0; color: var(--dim); font-size: max(.8em, 9px); line-height: 1.25; text-align: center; }

  .page { padding: .6em; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: .6em; }
  .top { display: flex; align-items: center; gap: .6em; min-height: 2.4em; }
  .top button { display: flex; align-items: center; gap: .4em; min-height: 2.2em; padding: 0 .9em 0 .6em; border: 0; border-radius: .7em; background: var(--field); white-space: nowrap; }
  .top svg { width: 1.3em; }
  .top p { flex: 1; text-align: left; }
  .top .all { margin-left: auto; }
  svg { display: block; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  .player { min-height: 0; display: grid; gap: .8em; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); }
  .stage { container-type: size; display: grid; place-items: center; min-height: 0; }
  .screen { position: relative; width: min(100cqw, 56.25cqh); aspect-ratio: 9 / 16; border-radius: var(--radius); overflow: hidden; pointer-events: none; }
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; }
  .on video { opacity: 1; transition: opacity .25s; }
  .side { display: grid; gap: .8em; justify-items: center; align-content: center; min-width: 0; }
  .words { width: 100%; text-align: center; font-size: calc(var(--cell) * .3); } /* as on a wall, also where the page's text is larger for a phone */
  .name { font: 700 5em/1.2 var(--font-display); width: 100%; overflow: hidden; }
  .also { font-size: max(1.6em, 14px); line-height: 1.3; color: var(--dim); min-height: 1.3em; }
  .buttons { width: 100%; display: flex; align-items: center; justify-content: center; gap: calc(var(--cell) * .4); }
  .buttons button { width: calc(var(--cell) * 1.5); aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%; display: grid; place-items: center; background: var(--field); }
  .buttons svg { width: 55%; }
  .buttons .go { width: calc(var(--cell) * 2.1); background: var(--accent); color: var(--on-accent); }
  .buttons [aria-pressed=true] { box-shadow: inset 0 0 0 .22em var(--accent); }
  .buttons .wait { animation: ask 1.2s infinite alternate; }
  @keyframes ask { to { scale: 1.15; } }
  .wide .player { grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr); }
  .wide .side { gap: 1.6em; }
  .wide .stage { place-items: center end; }

  @media (pointer: coarse) {
    .page { font-size: max(1em, 16px); }
    .top button { min-height: 44px; }
    .buttons button { min-width: min(56px, 18%); }
    .buttons .go { min-width: min(76px, 25%); }
  }
  /* A phone on its side, where a tall wall is only a strip */
  .page.narrow .top button { padding: 0 .6em; }
  .narrow .top span { display: none; }
  .page.narrow .buttons button { min-width: 18%; }
  .page.narrow .buttons .go { min-width: 24%; }
  .page.narrow .buttons { gap: 2%; }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;

const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const icons = {
  back: icon("M15 5l-7 7 7 7"), all: icon("M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"),
  previous: icon("M19 5v14L8 12zM5 5v14"), next: icon("M5 5v14l11-7zM19 5v14"),
  stay: icon("M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"),
  loud: icon("M4 9v6h4l5 4V5L8 9zM16.500 8.500a5 5 0 0 1 0 7M19 5.500a9 9 0 0 1 0 13"), quiet: icon("M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5"),
};

/** The addresses we make for pictures and clips. Each place has one at a time, and none are left when the view goes. */
function addresses() {
  const made = new Map();
  const drop = (place) => { if (made.has(place)) URL.revokeObjectURL(made.get(place)); made.delete(place); };
  return {
    make(place, blob) { drop(place); made.set(place, URL.createObjectURL(blob)); return made.get(place); },
    drop,
    dropAll() { [...made.keys()].forEach(drop); },
  };
}

/** Draws a card's picture in `box`: its emoji on its colour right away, and the still when it's here. */
function paint(box, card, urls) {
  const key = `${card.id} ${card.still}`; // the same card is another object each time the notes are read
  if (box.key !== key) {
    urls.drop(box);
    box.key = key;
    box.innerHTML = "<span></span>";
    box.firstChild.textContent = card.emoji;
    box.style.background = card.color;
  }
  if (box.querySelector("img")) return;
  const show = (src) => {
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    img.onerror = () => img.remove(); // back to the emoji
    img.src = src;
    box.append(img);
  };
  if (card.small) return show(card.small);
  file(card.still).then((blob) => {
    if (blob && box.key === key && box.isConnected && !box.querySelector("img")) show(urls.make(box, blob));
  });
}

/** Makes text as big as fits: `most` em, or less when a word is wider than its place. */
function fit(node, most) {
  for (let size = most; ; size *= 0.94) {
    node.style.fontSize = `${size}em`;
    if (size < 0.5 || node.scrollWidth <= node.clientWidth) return;
  }
}

/** The word on a tile's picture: as big as fits, from `most` em down to `least`, or not there at all. It's for the grown-ups, and never cut. */
function caption({ button, label }, most, least, share) {
  label.hidden = false;
  for (let size = most; size >= least; size *= 0.92) {
    label.style.fontSize = `${size}em`;
    if (label.scrollWidth <= label.clientWidth && label.offsetHeight <= button.clientHeight * share) return;
  }
  label.hidden = true;
}

/** A grid of cards to press. `write(place)` makes the word fit. */
function board(node, { language, write, urls, press }) {
  const places = [];
  return {
    places,
    /** Puts a card in a place. */
    put(i, card) {
      if (!places[i]) {
        const button = document.createElement("button");
        button.className = "card";
        button.innerHTML = `<span class="face"></span><b></b>`;
        button.onclick = () => press(places[i].card);
        places[i] = { button, face: button.firstChild, label: button.lastChild };
        node.append(button);
      }
      const place = places[i], word = wordFor(card, language);
      place.card = card;
      paint(place.face, card, urls);
      place.button.setAttribute("aria-label", word.name);
      place.label.textContent = word.name;
      place.button.style.background = card.color; // around a picture that doesn't fill it
      write(place);
    },
    shape(cols, rows) {
      node.style.setProperty("--cols", cols);
      node.style.setProperty("--rows", rows);
    },
    keepFirst(n) { places.splice(n).forEach((p) => { urls.drop(p.face); p.button.remove(); }); },
    fit() { places.forEach(write); },
  };
}

const nothingYet = (age) => `Nothing for age ${age} yet, so here are the closest.`;
const noInternet = "The videos come when this screen has internet.";

export function mount(el, frame) {
  const about = { age: Number(frame.settings.age) || 2, language: frame.settings.language?.value || "en" };
  const urls = addresses();
  const stops = [() => urls.dropAll()];
  const view = (frame.view === "page" ? page : tile)(el, frame, about, urls, stops);
  document.fonts.addEventListener("loadingdone", view.fit);
  stops.push(() => document.fonts.removeEventListener("loadingdone", view.fit));
  return () => stops.reverse().forEach((stop) => stop());
}

function tile(el, frame, about, urls, stops) {
  el.innerHTML = `<style>${css}</style><div class="tile"><div class="cards"></div><p class="note" hidden></p></div>`;
  const note = el.querySelector(".note");
  const place = el.querySelector(".cards");
  let plan = { cols: 1, rows: 1, side: 0, shape: "" };
  const grid = board(place, {
    language: about.language, urls,
    write(p) {
      if (plan.side < 2.1 && !plan.shape) p.label.hidden = true; // so small that the word would cover the picture
      else if (plan.shape) caption(p, 8, 0.45, 1);
      else caption(p, Math.min(plan.side * 0.55, 2.4), 0.7, 0.36);
    },
    press(card) {
      if (frame.example) return frame.openFull();
      paused = null;
      chose(card);
      frame.openFull({ card: card.id });
    },
  });

  let all = [], next = 0;
  /** The next card that isn't on the tile, going round. */
  const following = () => {
    const here = new Set(grid.places.map((p) => p.card.id));
    for (let i = 0; i < all.length; i++) {
      const card = all[next++ % all.length];
      if (!here.has(card.id)) return card;
    }
    return null;
  };
  let shown = null;
  const draw = (what) => {
    const { cards, none } = (shown = what);
    all = cards;
    const text = none ? nothingYet(about.age) : cards === BUILT_IN && unreachable ? noInternet : "";
    note.textContent = text;
    note.hidden = !text || frame.rows < 4 || frame.cols < 4; // there the pictures need the room, and the page says it too
    note.classList.toggle("wide", frame.cols >= 8);
    // What there really is, with the note and the family's space between tiles taken off.
    plan = pictures(cards.length, (place.clientWidth || frame.cols * frame.cell) / frame.cell, (place.clientHeight || frame.rows * frame.cell) / frame.cell);
    grid.shape(plan.cols, plan.rows);
    place.className = `cards ${plan.shape}`;
    grid.keepFirst(plan.cols * plan.rows);
    for (let i = 0; i < plan.cols * plan.rows; i++) {
      const same = grid.places[i] && cards.find((c) => c.id === grid.places[i].card.id);
      const card = same ?? following();
      if (card) grid.put(i, card);
    }
    grid.fit();
  };
  if (frame.example) {
    draw({ cards: BUILT_IN });
    return grid;
  }

  let closed = false;
  // The first time, the library gets a moment before we show the built-in pictures: then they don't come and go at once.
  let patient = true;
  const refresh = async () => {
    const found = await current(about.age);
    if (closed || (!found && patient && !unreachable)) return;
    if (!all.length && found) next = Math.floor(Date.now() / MINUTE) % found.cards.length; // not always the same ones first
    draw(found ?? { cards: BUILT_IN });
  };
  const wait = setTimeout(() => { patient = false; refresh(); }, 3 * SECOND);
  // One picture at a time makes room for the next, so all of them get a turn.
  let turn = 0;
  const round = setInterval(() => {
    if (!place.offsetWidth) return; // the wall is hidden while a page is open
    const card = grid.places.length && following();
    if (card) grid.put(turn++ % grid.places.length, card);
  }, 40 * SECOND);
  const seen = new ResizeObserver(() => shown && place.offsetWidth && draw(shown)); // nothing can be measured while the wall is hidden
  seen.observe(place);
  stops.push(() => { closed = true; clearTimeout(wait); clearInterval(round); seen.disconnect(); }, watch({ ...about, moment: SECOND, tell: refresh }));
  refresh();
  return grid;
}

/** What was playing when a page went, for when it's only being drawn again. */
let paused = null;

function page(el, frame, about, urls, stops) {
  el.innerHTML = `<style>${css}</style><div class="page ${frame.cols > frame.rows ? "wide" : ""} ${frame.cols * frame.cell < 300 ? "narrow" : ""}">
    <div class="top"><button class="back" aria-label="Back">${icons.back}<span>Back</span></button><p class="note"></p><button class="all" aria-label="All pictures" hidden>${icons.all}<span>All pictures</span></button></div>
    <div class="cards" hidden></div>
    <div class="player" hidden>
      <div class="stage"><div class="screen"><div class="face"></div><video playsinline disablepictureinpicture disableremoteplayback></video></div></div>
      <div class="side">
        <div class="words" aria-live="polite"><div class="name"></div><div class="also"></div></div>
        <div class="buttons">
          <button class="go previous" aria-label="Back one">${icons.previous}</button>
          <button class="stay" aria-label="Stay on this one">${icons.stay}</button>
          <button class="sound" aria-label="Sound"></button>
          <button class="go next" aria-label="Next">${icons.next}</button>
        </div>
      </div>
    </div></div>`;
  const find = (selector) => el.querySelector(selector);
  const [note, screen, face, video, name, also] = [".note", ".screen", ".player .face", "video", ".name", ".also"].map(find);
  const voice = new Audio();

  const STILL = 10 * SECOND; // how long a picture stays without its video
  const SOFT = 0.2; // the video, while the word is spoken
  const HOME = 5 * MINUTE; // without a touch

  let list = [], card = null, closed = false, mountedAt = performance.now();
  let stay = false, sound = true, refused = false; // refused: the browser wants a tap first
  let touched = performance.now();
  let turn = 0; // goes up with every card, so what belonged to the last one stops
  let timers = [];
  const after = (ms, job) => { const id = setTimeout(job, ms); timers.push(id); return id; };

  // ---- all pictures

  const grid = board(find(".cards"), { language: about.language, write: (p) => fit(p.label, 1.5), urls, press(c) { chose(c); play(c); } });
  const drawAll = () => {
    const { cols, rows } = arrange(list.length, frame.cols, frame.rows - 1.5);
    grid.shape(cols, rows);
    list.forEach((c, i) => grid.put(i, c));
    grid.keepFirst(list.length);
  };
  const mode = (playingNow) => {
    find(".cards").hidden = playingNow;
    find(".player").hidden = !playingNow;
    find(".all").hidden = !playingNow;
    if (playingNow !== inPlayer) playing += playingNow ? 1 : -1;
    inPlayer = playingNow;
    if (!frame.example) frame.stayOpen(playingNow);
  };
  let inPlayer = false;

  // ---- one card

  const fitName = () => { if (inPlayer) fit(name, frame.cols > frame.rows ? 5 : 6); };
  const describe = () => {
    const word = wordFor(card, about.language);
    name.textContent = word.name;
    // In another language: how to say it and what it means, unless that's the same word twice.
    const more = [word.say, word.english].filter((t, i, both) => t && t !== both[i - 1]);
    const line = word.line.replace(/!$/, "") === word.name ? "" : word.line;
    also.textContent = more.length ? more.join(" · ") : line;
    fitName();
  };
  const buttons = () => {
    find(".stay").setAttribute("aria-pressed", stay);
    const button = find(".sound"), heard = sound && !refused;
    button.innerHTML = heard ? icons.loud : icons.quiet;
    button.setAttribute("aria-pressed", heard);
    button.classList.toggle("wait", sound && refused);
  };

  const stop = () => {
    turn++;
    timers.forEach(clearTimeout);
    timers = [];
    video.onplaying = video.onended = video.onerror = voice.onended = voice.onerror = null;
    // Let go of the video completely: a small screen can only have one or two.
    video.pause();
    video.removeAttribute("src");
    video.load();
    voice.pause();
    voice.removeAttribute("src");
    urls.drop(video);
    urls.drop(voice);
    screen.classList.remove("on");
  };

  /** Turns the video down while the word is spoken. Where a page can't set the volume, as on an iPhone, it's silent for that second. */
  const soft = (yes) => {
    video.volume = yes ? SOFT : 1;
    video.muted = !sound || refused || (yes && Math.abs(video.volume - SOFT) > 0.01);
  };

  function play(next, { from = 0 } = {}) {
    stop();
    const mine = turn, on = () => mine === turn && !closed;
    card = next;
    mode(true);
    paint(face, card, urls);
    describe();
    buttons();
    const word = wordFor(card, about.language);
    const spoken = file(word.audio); // ready before the video is
    let shown = "waiting"; // then "video" or "still"
    let over; // when a picture without a video has been there long enough
    let spokeAt = -Infinity;

    const say = async (coming) => {
      if (!sound || refused) return;
      const blob = await coming;
      if (!blob || !on() || !sound) return;
      spokeAt = performance.now();
      voice.src = urls.make(voice, blob);
      soft(true);
      voice.onended = voice.onerror = () => soft(false);
      after(4 * SECOND, () => soft(false)); // whatever happens to the voice
      await voice.play().catch((e) => {
        soft(false);
        if (e.name === "NotAllowedError" && on()) needTap();
      });
    };
    const finished = () => {
      if (!on()) return;
      if (!stay) return go(1);
      if (shown !== "video") return play(card);
      fresh = true;
      video.currentTime = 0;
      start();
    };
    /** The picture and the voice, for a card that has no video now. */
    const withoutVideo = () => {
      if (!on() || shown === "still") return;
      shown = "still";
      screen.classList.remove("on");
      say(word.story ? file(word.story).then((b) => b ?? spoken) : spoken);
      clearTimeout(over);
      over = after(STILL, finished);
    };

    let fresh = true; // starting from the beginning, rather than going on after a hitch
    const start = () => {
      video.play().catch((e) => {
        if (!on() || e.name === "AbortError") return;
        if (e.name !== "NotAllowedError" || video.muted) return withoutVideo();
        needTap(); // no sound yet, but the video can start
        return video.play().catch(withoutVideo);
      });
    };
    file(canPlay() && card.video).then((blob) => {
      if (!on()) return;
      if (!blob) return withoutVideo();
      clearTimeout(waiting);
      clearTimeout(over);
      shown = "video";
      video.src = urls.make(video, blob);
      soft(!voice.paused); // the word may have started over the picture
      if (from) video.currentTime = from;
      video.onplaying = () => {
        if (!on() || !fresh) return;
        fresh = false;
        clearTimeout(stuck);
        screen.classList.add("on");
        // Not over a video that sings it, not twice in a row, and not again in the middle.
        if (!word.sung && !from && performance.now() - spokeAt > 3 * SECOND) say(spoken);
        from = 0;
      };
      video.onended = finished;
      video.onerror = withoutVideo;
      const stuck = after(6 * SECOND, withoutVideo);
      start();
    });
    // Still downloading? Show the picture and say the word. The video takes over when it's here.
    const waiting = after(1.2 * SECOND, () => {
      if (shown !== "waiting") return;
      say(spoken);
      over = after(STILL, finished);
    });
  }

  const go = (step, person = false) => {
    if (!list.length) return;
    const at = list.findIndex((c) => c.id === card.id);
    const next = list[(Math.max(at, step > 0 ? -1 : 0) + step + list.length) % list.length];
    play(next);
    // Next and back are a choice too, when the child then looks at it rather than hurrying on.
    if (person) after(3 * SECOND, () => chose(next));
  };

  // ---- sound

  const needTap = () => { refused = true; video.muted = true; buttons(); };
  const allowed = () => {
    refused = false;
    soft(false);
    if (video.src && video.paused) video.play().catch(() => {});
    buttons();
  };
  find(".sound").onclick = () => {
    if (refused) return allowed();
    sound = !sound;
    if (!sound) voice.pause();
    soft(false);
    buttons();
    change(({ state }) => { state.sound = sound; });
  };

  // ---- pressing, and going home

  const leave = () => {
    paused = null;
    left = true;
    frame.stayOpen(false);
    frame.close();
  };
  let left = false;
  find(".back").onclick = leave;
  find(".all").onclick = () => { stop(); mode(false); drawAll(); };
  find(".previous").onclick = () => go(-1, true);
  find(".next").onclick = () => go(1, true);
  find(".stay").onclick = () => {
    stay = !stay;
    if (stay) chose(card);
    buttons();
  };
  const touch = (e) => {
    touched = performance.now();
    if (refused && !e.target.closest?.(".sound")) allowed(); // any tap will do for the browser
  };
  const noMenu = (e) => e.preventDefault(); // a finger that stays down
  el.addEventListener("click", touch, true);
  el.addEventListener("pointerdown", noteTouch);
  el.addEventListener("keydown", noteTouch);
  el.addEventListener("contextmenu", noMenu);
  function noteTouch() { touched = performance.now(); }

  // ---- start

  if (frame.example) {
    list = BUILT_IN;
    card = BUILT_IN[0];
    mode(true);
    paint(face, card, urls);
    describe();
    buttons();
    return { fit: fitName };
  }

  const again = paused && mountedAt - paused.at < 3 * SECOND && paused.opened === JSON.stringify(frame.opened) ? paused : null;
  paused = null;
  if (again) ({ stay, touched, refused } = again);
  const wanted = again ? again.card : frame.opened?.card; // none when it was opened from the bar
  let begun = false, patient = true;

  const refresh = async () => {
    const [found, notes] = [await current(about.age), await (await store()).read()];
    if (closed || (!found && patient && !unreachable && !begun)) return;
    list = found?.cards ?? BUILT_IN;
    note.textContent = found?.none ? nothingYet(about.age) : !found && unreachable ? noInternet : "";
    if (begun) return inPlayer ? undefined : drawAll();
    begun = true;
    sound = notes.state.sound !== false;
    const first = wanted && [...list, ...(notes.library?.cards ?? []), ...BUILT_IN].find((c) => c.id === wanted);
    if (first) return play(first, { from: again?.time });
    mode(false);
    drawAll();
  };
  const wait = setTimeout(() => { patient = false; refresh(); }, 3 * SECOND);
  const idle = setInterval(() => { if (inPlayer && performance.now() - touched > HOME) leave(); }, 5 * SECOND);
  stops.push(() => {
    if (!left && begun) paused = { card: inPlayer ? card.id : null, time: video.currentTime, stay, touched, refused, at: performance.now(), opened: JSON.stringify(frame.opened) };
    closed = true;
    clearTimeout(wait);
    clearInterval(idle);
    stop();
    if (inPlayer) playing--;
    if (!left) frame.stayOpen(false);
    el.removeEventListener("click", touch, true);
    el.removeEventListener("pointerdown", noteTouch);
    el.removeEventListener("keydown", noteTouch);
    el.removeEventListener("contextmenu", noMenu);
  }, watch({ ...about, tell: refresh }));
  refresh();
  return { fit() { fitName(); if (!inPlayer) grid.fit(); } };
}

// ---------------------------------------------------------------- 5. Built in
// Eight small stills from the library, made with: cwebp -q 58 -resize 288 512 cow.jpg -o cow.webp

const BUILT_IN = [
  {"id": "animals/cow", "ages": [1, 4], "emoji": "🐄", "color": "#2d4a22", "words": {"en": {"name": "Cow", "line": "Moo!"}, "pa": {"name": "ਗਾਂ", "say": "Gaan"}}, "small": "data:image/webp;base64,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"},
  {"id": "food/banana", "ages": [1, 4], "emoji": "🍌", "color": "#4a4010", "words": {"en": {"name": "Banana", "line": "Ba · na · na"}}, "small": "data:image/webp;base64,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"},
  {"id": "animals/lion", "ages": [2, 5], "emoji": "🦁", "color": "#4a3410", "words": {"en": {"name": "Lion", "line": "Roar!"}, "pa": {"name": "ਸ਼ੇਰ", "say": "Sher"}}, "small": "data:image/webp;base64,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"},
  {"id": "clothing/shoes", "ages": [1, 4], "emoji": "👟", "color": "#1c304a", "words": {"en": {"name": "Shoes", "line": "Shoes on!"}, "pa": {"name": "ਬੂਟ", "say": "Boot"}}, "small": "data:image/webp;base64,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"},
  {"id": "animals/duck", "ages": [1, 4], "emoji": "🦆", "color": "#1f3d4a", "words": {"en": {"name": "Duck", "line": "Quack quack!"}, "pa": {"name": "ਬੱਤਖ", "say": "Battakh"}}, "small": "data:image/webp;base64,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"},
  {"id": "food/strawberry", "ages": [1, 4], "emoji": "🍓", "color": "#4a1c24", "words": {"en": {"name": "Strawberry", "line": "Straw · ber · ry"}}, "small": "data:image/webp;base64,UklGRsQVAABXRUJQVlA4ILgVAADQiwCdASogAQACPrlcp0+nJSg0JDMI+oAXCWVu3Pa9k3A5v0axwAGzMI8b12elr0whKbcG36b0dq2z6V/KY6M93Vehz0z+Qy/PPKN877E7Fe3z3D/uPGKRbvS5WTLXlVM+Q8p4dv23/2if5CiytmlBT0GlCBPWZBTznqqp/+hQaqzPoQJ4SiyAfvNGYw8J178GxudBYQmCxj5aSnZe9I7dCPHc7+2CTYeqvCll28fyaW71mgQwKGSmnbFF4OjPz896ksybKc2oZDUSnta0ZjInBX1GAgPKlBW/t9i/8JuwX7u31Nm0AQKlenWMlf657Yh9k5qT7vs5gsQ2Lv1APem9tyJ99Olk+nRsLrSJIYRmj63VPU+oWpqwJLzgCU/qkAXOAwiyFcfcFM1jyqEK9FJUMaNormff75j93njDoMPgLIt/SbRfOoxDkyE5a3bpuHJfHFnZJ9ObHXe95dvPFNdIuaE+/+ZKfjsdx8uQhyTRP6zDOZhnH+wKZq0ozKfojlNeqGR3N+HmXYQawCNMf7dGL7BcJnf2WYvnZyxYklApSgK298qeXy9mrXA+8LcIg3HvVVHKL4N9zaiNPyYghtqK8hLoYUSjUL8H3BgCzUWrYlqmnfz5IKRRy0KuikkT4rZainNo7CyJqXx8ZWosPShaMTsq7fkyj8ub6opW8BbbkItAzSMf5RZeGj09XaWmpM69LDKwCtn2qgtORYV4Zqrv4voJSywUs17lbCAPsR+sThDEhUJ0QndvPOy8rqtKuZwOMHKLXdvsLWJH0B6mWEY2xRVJc8pbduAlFFbYiI75KScu81YERfNkl2CdXCfSCriqFJRxx+sfNJDfPp1rkmqO/nveovEiztHRnhKuG4s7JuPFWOYxVi4R98DlD6cs0+VMtAKfcFpHBSATUgTGMgFrDC3CUuITQLCIuZGtCUOytodYyUFt1Nl8GeDNNZH6aPFFx4ZL4grWyS2YIwzys0SyO1cTq9ca6IY+r+Va2Zr3PKA7a0MWCxPQ6Y8l3otrRT21ajTLLly/l7DuRdtqHbpdGU1oKiq/IJWjyNXxEG+qBQOb3i1rDwRx9DcosK0g+Axzsqm5ovNeK1lc/nHq551QtbholnBjyrHsYiO+dINQL9pMXzIlE3GfBXjgcpm5BRkbJKlRoZ5E6Mg4Pt4fv8umbUSWY4XiAATNsd3oDRL0ia273SXVCBG+h1kxW7ITftDwIpGzVu8DrSt5mgtjA46WaBmDHrXW82uKAq4FT5bCbnnaE6MDUTqtTEC2s9cE9HxnGJaGR0zifNE7TEH1vbSHyqtZuCp2lmrukae3NCjti8CUqh0FqslMK6XUXi6ALk1183ZBG6tmoow20Jx0fZEUL49UF9H0NjrnAR6NTrOwkRdsKr6UgXjBqWvsEEMplC/oxTfTBIK6M+29FB9az/ETxdZ/PYdI2Uiq07l3akko5YcP+rhdyuajvnXC3WJP5OgRYIVLR4emWzL4FThHkHiBQpLX7eF2wAD+7vlZku+RfX3igMD/lh8lRAGWmP6BVd5mFD270HtxAgI6bPUZTqih1ztF96V6m+vsCmLb+zPjSXmD5E3GiGfyDOfONgME4O4HdZjvx6dc+V34OGvUotuVh84MYpOVBkBLS1na2PyoIj+QYKT9PL4gjhGVss39cGKNvnTyFTQmdP8mV3eiBCPJ3wcwQSDW6Vqe4EO+Q0oA843gL6SrB0KhaqE6AHUOrEmz4aMMogHQ3Ht1H8PAPNrRJDOmgm3z4Q9i0gfpc00d8ul33BcqGzseE4QH5AYhJQuA1Q8DMlOyJL0BScP20nwgme5ve59uG3v8KJ4K3xH8xqr1a+WE4o1/24ovdk9hqV76Biaxdkk4GFt4iuE08CWbYwFuKUDouS0OnysLcNeea6LRTe3n0+mF2rIzHRZ6DRXIeB5Hs2k5VGNG0qseGZR/n/qvt+gNEj3z60WtkVlRDKYc3MBKEzqZLSNKihbEDVBP7VP3IZHg5lfHswo13r++brv12U7IbvDPnQ4ZmSJyuLxXJYgHsX9pq+16hLdrLa/Q86BHhBhOnb3J/7JirSTjKUyULUQzFLQUJ7ebfPAQ03l7qzZWg2jTGdvnc8u+qnbd76GP4K4PzutBQ7p+/qYxEV6mEOe7TNDsV2CDowacaZd/xYyB/x1urGc2OCnIoGC+vNsaAUgj2PFe1xtYQ4sY1qvI+KIH9ffVDxs8EaTxPKBx1d6uIaRdzYeT9xQq4kG8lBeAfG21GQhC5JJunIJyvaSA6roVK1OQNLJXYaPUKnCSbdYug4qs8LL5aZ873LQ3IFgm/ri70TWli827Nxo8bBev1sLB2zUH5iKwBTJ5k0MvosGjkVLJgOXLVQ2cE6vT3FqbPtEd+GFOi+hryLPrCyWJFZC73JEK19y0hOHbtspzQyTJmh/JNy2WJSLilUnYi3xDcDhk3HCkdjPIOA6LWrxd6u56ABHamahyzyvYWhIJnKEkU8qGVrPKL2fb+aluW8jB3sGBXWun7MLshgSBUyr2372zHTjOHnZnofniQjSFFAzEyl3SxMRfOTC1QZG0Qg1DuVLUxI6JXpyJKSMqdJ7FWyo7oZI1sp9sc9n4enODFGUvr4eTgWQKGCsqHVdSJIxuEjQeFDgKG6i81vfqTQiJtw63BiTT2yZM+Z2WiJLreg05EFoiWRWyId1nBX319ghavMuhQFi+LU6wErZaosJYp8rK+IP/IVFKUfTtEYVtolHTk0Ck+1pIzGSlLgQoCk/eJTFeKoKdKkGUErA1oLopEW91TKGH+HnBPmjyY9MnjeqQoREDvMExZIjoA843qHm/t+vqY7+6w5Y2Ose8po1NB1HnHlwizCY+gfyU+0/tKxXB1wYpkEEI1xrZ4aRVN73n+EPuxebbhPxKHg+yvQtzrcsC6b/X8al1d6CdIKc1U8zS0yukTDqJNMbhL/7qh2ROseXAZYMsnxyUkBY0yc+knmPQsJoYXYBWuWFLokMjZlLo3jIaavgdFIHRbVwIU4AUjcw2GIJTFLNfDRRJ7QNsZKUtPecmLIqeQyRdq75i45Yee3xmo7iDQUZpp5CL7et0sRpJGtTAuCp5EK+paigGKpbvsVLOljp6Wvsc1lHQhMRdFmO5YPL6l3SFM9i1aqrN7cySUcicsNNANm2XaQ7Mt8NgvdfksXpnK1Ca1mR6leXHl5Om7UFh0GaD57Py1+qnVidKELB+n6/LYc7rEwrVK6B3eWen+JSzWpNB28Zoq/QOdGbA0b8zk69uOGusbm49aLiir7+OiGjdhvKViw04JyvusQCDYMyxWkCwcJnne9BE3IpoOEdqEcr7CUbt+BBcyL8n4dLLWAFSSko9ewo9GcvEdjJYhccFVR26UCOjxnFcIZDb948aYFLCifIUnNrsMggtjPG21HJY0YTbzuBq1GSSL+ClHUhLV4zsq74+2urjoElF16FngIyaxKzTICTtLw38cIdG8gwz40Pq0g5v4auZDxvRDw2iV4KHutTLivYVbFeosVoXm86sVdfsHwQasWIdYVFKfD+O/Ixdn9rGygb/fM0IN0sFFg3r38SplwRdtY/3fFCBW6K5p/KfE93jMlWBTqaagQdYI/yIcyxiqLCXcgm/ZLqlnPgZYtg3eykQM9vyzyOV9Dy5oWXhuJp5tspTARhDGxTcM7Vdk46jYBhwc8ee0PSZgtzLvRNAndW9CRIgqhXkXTMhmUJv+Lq+/3Bi4NZelRgBi33ElmHeK8u1WF/1YZCO/sA1m16cxxdScDbjrRVTDLt450XMcDonNGc3UZ0Cag+yy8lURC+Jk8ece8U46QCmIm57Ssxf3Z/Q8+CqLYwecerpIqnl2WcYO6OBFJiOhnCf23N0C9uv/Utjhzh2fjDrEie6mVOBYJasCMWh/f3fCiTJuvssOTZQ94VVEXXv5W7i5l2uBpdzbUPJ/WbGaZY8jprQQ35xEHmCp8cjvebauJpWLAv0lGaYc+a3YCI75/maPQcMyefKCKtHHLahEjjQHYR0aCuUVwSy7Yz0SvjZr2K1zuhk42koaHfuaSn4U7KI2SwX8pMzATMs64JmpitfqgfkiLZGXHRgrMfrXisgcbT4kikgKeH8hfXxLfqZ+fXkObLoPdW6JjArX7sm11qr6t++sX9maPsV3BruRi05dH8zYXOM+xdNkWmU/R1B6Ux6XW6l5SoIZHZ1oqgt+KJ2RaStCsvsp7jwWlKrn3bM4ZsHudPPhDrBTwV5dlO7Z+vaYnWlSrsGfjxqWthEhnyC4d63zngQD3YgtT4tjTrS31xIOlzR7XHMhHYiBMIr19TFtUEJm5f6c2J5zRWA+URMGk39WW/br9qTr0MLaBh5/iMofZTxheMMRPnbx4VWWmAq9F58Hz3FtOq4qB9PfgsMIAqKnGK4AGyda9zuVtWA7ZulmsDuIbsVXkMHGKkInM6LRPXc0v4so5Iup14CRwgxDDNX1Qjd8+cTeO8pBAZZ8IYnk5eRHZ01pPJlppcDQsePKhIhL8wNyFr30gPiOWbcj5L6/8G0wEp/MGIlqM54Anqu13jImQPznebkUbuTIl9ajs0img1NZU1mq5rdP4JUhIakx3De0mlAmP68KkdA5qCkIOBVvYgqglikUoc5PjfmBUlIt5FyIniWyYntK1rG36wqOGMm7H15fMpmi4nJ7ITTciP11s5yH/ojg8jYdTJRxaK+hMS1MTM5LNIxWVwNGyOh5KeznUIGAgWYwpgUHSuuzSFvf0WDmRobyHTo0pnrPv8uY4C1AP/6+FF2swysGgPZyQsHyzfbtSjhe7aTaZb7iYrLJIINmTrtqFUxO2pqqK7VebcR6mNvicGRk+i1+IMDJNovn/0PtKmLxqwTclsRX5P+yyatgzHTP/hAuNy5FtEwMn1XIibHKK/8w2x587EmAP+Q/N2vXkhf6A34XLSd40/enHELt4akCUVa3PvCeiaxCBLm0/hhlkjCNl1v6G23mD+nIktT64DuQZlP0NiOiOGwMzK9YaBB7NGvxX8fWryYmuKJhB0+hEba0MlVSjpbk8CujJBCDtSeNq/85VFN5xxCLqV73+3BdB021DzvAJ5Lvf2m2cyKZPsAvYNq2yd/voIyG34UqsBqByURTj+16T+V8hS+N1H1t9uRCN0pkn9KFub2Ci+H67b/NsYW71YLj5lXO3cG72lNrlTYgHPSQ4MooNtSDXB13CZFaMVgoQNfS4WP8C9PNyON/llkUZjaVix8vDmKyAy4asH7Z5EsfobPUnQ/5blGJW+FiDXwacZP3yH9O8+lTGMQEyfjqlIqbDS7dkYGOUg8Or8la2CFcz5CxMmRJRYiRjuDytV6HPZ2FR7V/2lwKrn3qEpj6BRHf2Z601vLDGIPLWSGgawEJGJWQkpRxFIUmePnga2V7MAIweyYRJXnR4mepKgqE8CNE+sYRCm638G360LNzPmth1XHqjfrmR7yRuAXv1ysbMrIv8LJD9lIKG8CB8WEso1i/ewqxMHTuDQnlEELidhh7jF+wv3VAnryXFYjapPDzTHhaYF5tbj0St99tbM79gOzSOBdtsj7WmWJdjZKOAW4i4f8Bpe3EDbpnHB8/NslJYTCsT2SNee7Ekp41zzGeGDbwanIh6VZBvelvvn83X058H4snseCjCeapazNcQfDgM0HMux0kjIjCVtmdwoWJxlrSEIFZuwIv34FQQnBcsCqm8srOQlxqNwectEd9BOCQA4GrUV5/oTk5Xh3SqHDFUOPw1Tppu/Qgo+zBPf9OLTmFj74rZ0tu67tXi6sdWESSQv69tpGquun3lJwuwZfGLoKqyrq0FCbd3Wmjqme7z0rBKqyYdK0DeWa4fV4bSFe7Vu5tV522jXVK6yOA8DbedssnycBFjhxE9Flk33urjExzJ50FO/7xbXX3vHvDe/yeu8eYm4KVEBurmkhTIdnzTqEBVMGmo+gClOZaLUN4K/2E/IP8KSAocJ93bWQooBU003HFldOQcxziVvqv2ykdWL+Hly59QsCE8S8sIemI+86ES6r0AxETij7XCAcal+qfue0+xWDRwsqmyv+EuhBE7dpvjW9pHsnvI9eu8+GmWlNv0hAV9fxbthche10i2wiK4Mpwf8z7Yajppv4VghW17uXCcRNdkuTQUpXa5//isRcZte4yJ+16cPW960B35Ikhp7zgXhsstBnuA9O7YVRJ7lE/tXALwugi+BUsmTPO088mEsZzxdDzI0gQTFU2t+MlGGGgsQA3U2AcmdCzl6+Fm5qD+arFq8k/OWofPqU3g3gwBdfIh6yejiB7DhWUlDlUGv9fFztBhdh3mDfmR399oBCdxvVYaYxr1jsiFiUuk7D2Vmi4l+loWgP/Fnw3W0+Rt2zmM0Cz7/HxvGKo1QT0+j2W34PnV65NsP6ypBAgKVsHbgBxdRd7oeEsSNdlTABCX0VplfMpwwJSDJrekVrAZkItrsDrmsPxUx7IkhUaZTme1B+vo6cxwD1lfugtBJBibY73OVDLG4F7PgW5skVli6HDsa1dAq7eibvq4dQgvsUOHsLurCF9yKI/fn71rANaetPEE/aFKzC3mqpCgXvB99VcYD1ouoBj2b5GT+n2Jsv7weKBuEHi7Ms4N1Ovz4RlhXBo2gh32GryB/LJ3rXMI0UuGYg6Gc8toMV+Zup840cFEabj2COlfjGFnvvq4E2uCMpuvEZ8My24mubEwTMexGcR6ZqDgwz9k8iaGjpPXqLVVtFfPuHTWp7H3hGInRN12lQDe+cUldCZ4f7ztJdExR/R/GKBMEt4slnueAUunJ3QmPry8f8/XjS5BfjI2ku43ylCI2gZwXKZETxcsexJhCovXRYivH2Uk5+Q3APj7dJwPPrKKNXtlTau7x0rP1djR1QJ7DC4+AsZQGHQIIZzJc4T7xALN2rQ5L0iLatKumlz3r0dWWALy497oM1mIKBrh+hoModOcS6EtPGZ0C8wvBwMLUJ5ENAiWIpyimK8467rVqLWAD8FJROO5eBjAQiAVgHbKBKGROo2/UTtbEdM7Az8NNkcI+UE02PuhqCDA1sQTtsiJdX4pDaOMStTypND+ct5WSCMWyx/82E+SJPsy779uaiW2+ZUGNv+q4kOcJMc3mAh19Vfc68GRSLHAeR6BuMFDrWQ5mhnlLLciiFoRALhzEM7LIhXnuIBqtDBrXpbU6FjLMKjO55/M5I0QtlhHegNYA5gMBaQ5u4yg9R9l5J3f+1gxZhgfsWXtUpeiS5RwB+cqfBda5p0A9Hle+rAsnVraq76E6E8BIRKdmHqhLIlDhfk8QTD0jJxLehQthxw+QUO8auIKBquMvMGRzNY5wX1gGM6JscyzpO0shGuyE4EiixY/DEdZyA2GpzGwV7qtJ4dYKhr2wb4MCTS14vb75FmMEFeMfB+W4w4lOkDX94AX/fpzNpWQAA"},
  {"id": "animals/elephant", "ages": [2, 5], "emoji": "🐘", "color": "#2a3340", "words": {"en": {"name": "Elephant", "line": "Pawoo!"}, "pa": {"name": "ਹਾਥੀ", "say": "Haathi"}}, "small": "data:image/webp;base64,UklGRnowAABXRUJQVlA4IG4wAABQNwGdASogAQACPrlWok0nJKMopxQ8aRAXCWdtv4S1mW4cgQUDoUavD7XjjKZ87/wPBH9A/Of+vHNfk/tOdv/w8i/23/k83bzLXGF+nzNKGkmnpMfjeib/+PBu/+pkK649VF3ebo0wFhwxgpfcdzZAG1EhavItldceqi7u4G49pUCOhjgF8E/3HCpEXXB2ykr+KuCXXVYS67aGV+qpKkgWScx/JjyLPLFDdOYt4jLB5aaMmH6F8Jn7dkoQ8CaUtvegd+kU4thDhLtOhaf8HOofkMWsIXTJWYtKritz0GNQIT2knkWQlBbYHL6naCQV7W9/GBHa4/xw+B/N3p9YXJdgxJWsdy/a9j9ZsJ6Fvmk1FtutUoF5trTw1g81IU3MLZWChmprvsnbhaCNWGykTtdQup1SEhyvNRQ8s6EfCgSXVEWMogtCjFl/sOCp+1X60rvfbgPfPm8A8CAeEdVAXttkYwofd7kL/yEHnxl1ESQsFmsN75+uLTRa5GPZ4RyYZp9KwIaWMynhE5vY7UinL2tk42JEBcFvLFPfhFijqZpjiS5k5J5lQyIvH/uR08CseLO7vGvWjRK56c7+yqfhu9UCZCSTWuGwpCrpWpKcHWoz5rBVACRCOvbRKjqwN2K7pGJbWgZaW1Dhg5Jhwn/WIBRwbTJSQ1G1E8SLO2WxqvUwQcupFzlPm8S6PLMUWjJp8tWa5rcRjkcgw1hxGlCGTQT1vbvmjgd7QcLisKF0Zab6SAqEWALoqEgaIqnUFhqX6QL4eaDl9grMS//UG7laW2LT0iYb625o4eWjSsrDPdAvE9WxXEwANBtIC8ZKstj/Wm1ZgeyRrHGstjTlM/jBlfCSoSIItGznrR0QbWrJDEyn3pJ7kdPke1NBRpgNB2vU6+rwe77jzVRNm2qzB/ADmxJDucziJRhZuoSNg7v9fet8Y0TUj7tXTl/AUnm83Q3u9XluxeEuYbfQrtjcrfjuDG04ggIUGGVmtOmcmiC1dszJhgEni82UzLd8X02AH9cXB3Ucl3Ds0kGQmidXylEEWpu2jURteUfZqfIjr9VmXA6lRopyxJCkXIM2UOgxYTYXLx/85NmptbBMv6FpazdKdphrBtRTxgQbrWzyR8atVlP339lHiXkWrQPLjK8vfnENuWxsDp+BgTq0ZokVaxK9DifRb07thFC2hMZP4w8VD+XKwwHCC9c9mpVPWISH277CQ14iaTjRvcc8L9iqhbT17dQw+pG3GLxat1sGaAK346mGPt/BxkaLgCfEIjXWbpr2kS1NAy+op89es8N/u3BSJ+CIjlQEHK9ykb7D85m/FCdxrIxu1LFlun8Tl3CYyXGkrc6zCxQIGcKoo3WgmExschzVYBbtmCTOfWSt4w0rA93bXEAOHbWAgOHEsy33fxKZtgmYSc1fjuUzp9BnckQH79EmXHaf9FAQff696QtsJ1TjE+RrXJInd6ZJJuVYFwqsvdNXECYMF5MP8sl3tEoS1niVeAjTMWRe+CIPrfWZd1/VdBZF0mINHHPg38em84M/Zuk6AlrGFxg4qZyD5Ot8kZ/Fp0lF6DDdMSih7lZXn9YF1CdJzaQDhiir5kUSYmFe/pYWwUYu/+o8ev0LVHc17rC210mXmo+P+oDSVHQtFMhmrvyfGexKdF4ksYLvO86fbb1NhaVjFROJz/T48O6yKoqLLJzE0UhDPJfukP1XKcoQoyAXgQP+YqBUpqlWl0pwPAot0UOF9DV1Z1+JoZxqxdGt3HGmIFSw6aCn6WRlfV0xlpgO9cZujIz40GoL32Jyqd8vVk5tJyZucqduQW8CmF6HWeoPL1lg1O/JozyY46DZe9oZ1UW094OjOZKJB4nrDKWy54rxsMIbtvmdC55Ly4gNr6mFNucySUswr9jc4sHH+23EUJeLbA0BB+WFwvqvkuXwMb+xxx9pn/fzZG7y03F+Nc1ZpBichveO3ozJ1SHu8Pgt32nElY+BAcThjqy+q0JCKnRwMbJP3bc22IG1XXUvn64OENBnQ9rXiByivTwCfjnqrZSjNFjPl7iVUyXeBXDTwZyhbMV0hoI1xHDGAFn7ZWDB3Mp8NjeUslw/x861RBmkPvmTTwEiJg2W09flfZdosXoMZb577k+7gE6gs48Mklp4u3YxYieh6TdrazseR1dFoHzNmf4tmMHQFyygkuyo4lWszc5u9q5S7msgUAfIM3wp9cYNu1JCEOnU6JR7hsWcRyJ79SRY0NoblDyO7o0cSytsF3xexz6APBBPEDvf0yr08iBfCZpcPHt0ehqRvr9DaRiwkWZTcjTtHXRq/sEzdlctVBDegEvUO7gDLDToU+LAZGNWeyM1SsiHjttAdv3xGSfajLAV8VIDFbr11pmSuMpzAPQlwArqna9DbNYXULgYC9sK7ZmUKwDAAjJ3oZHLbwC97A1jRChyLr67kQWHt47eyxFaovcd7HieEZ/nXluFEQaW5VohFsKnn3TOKLX3lj5oNtxCyool+moRd/a96Ka8L2wVvE/mmCWjppiDhDz1RXylXTmiFnc/wNnzY+yAsIbgoemHS8W5eO4SK4NsVHj40/+pMdH6a3jrytFSwCJfdFVZuEc01T0xmY6ufbq22hbyax7tpmnRFEKZSev67Frq8HNzAlixMH1nW+N1vG9RTMpaVXU5OTAB1/HTVcbaYAWhMOIRDZGmHMEqhO8KZd/TVahc8rtTAPtyfI+AZqDitmxKMIO12ZpDghn3U7CyWAPRr9stydbFmtYeEi+J6HObr9pdAti90A07/9yeNtzha8Kx3BdVxjZcu72tcrTFIdLX5lVkwLGiBeW1yXfDsZ+9K/ooDShXrjfKOgfXHAqIWlQ89V5i06quI6K0Zg2UMji86xTClE6oVKTmdGZ8l8PDSvhuAyVZlZwhYg5NUFGT8RBS26eR9ar9hBbxpgvaEzlhn6OJSej8ZHQw7VkLaq3m22hVdzsJGqocMnamrmUeVpBo8G2zMU9ijym1bWPRvVHkUnMllqJ4kFYmZFHxEKbX4418AJNyyVfEfGbYsPGWX8yN4xhTO5mYuJYINFsW6kateL1GXYyJ4xdhAoZBjpnNp1V6CTu2T7ulv0snsIP7qiHnEx75SBc8n1HI/lHaR6/p9vtssvvA1lkzxKzaVmY6Wpmg/9quIue+VHN5FyzgydqSlI1iPxiYxZmAwO9qejNwvY0JB6pLmt1uB5pZzOJ6Fp0qxSVaK/ejQ2dywX7mJLFvmI5cyukrur0Vh7Ra+faI56T0c/V6OkiWyTqhgBbHfJCfNqXfeB7ga0ETY5FbM+/Mdr+ve90fFGVUkiYwcaPmqBDNL6GNav0wBu+U2AAA/vdE+iICTqdltN3xQNBrmSlCACPFuq4jWCjgcwCH+2lFWjIoTdGKBV5X3ED9Oq8tytuU4O+SJxdgQEU1/aTgAAAAAAEaGAvw0AAOU+Zc/twVZ2gJTOkcHQma50dynxaWTixPN+dWojFjgIsfCB3JtuMXQa96YX656ijcwo6aoK4YfP96bSHrjBSpwvBG+Ui5YRhY4Go2NG1aeYAABQ6BdlZheuFCCZJYjg9cVCYVJHKNX9JqV09asaiLnDEfXAFbceWIvRzzsE5yO+xeKt7qReN27I3ThwCdHB1HZd+8TqUyyr3SvRe/24lFhp2Igv9ZOus9zkQdYWYKIwBTJjAM3dQDIyvGLq39ln5J+c4wdlBD/UaSIJ4+4jXBPdWjET/JUsfLiDI4xw3PQdquSZ9+SLPu4i7zHgJVyWBjFtAWyJQTDglhTTKzhO8XbCHgaXIJJWQLhtplyDp0QaIpn47TH6A/Q+sZVmxhtWmY0z6UVBXMqvwExliAN/W5WaVMMx0NLO9PKlAzDvu9MxhZ7P2PzjCQTOlZiHH9w/qfkAaVYmJsGgSkS6FXGivhk+YsBXEp632Jt85wIgB/AgFw8eiGVms622q0/j/bhgjqlCf3VlnJMRKmyRjwaZ+xKIehfaeaGaNB4HR7XkGWXQkkzdYQWKMIlgR+8xavF7Opu6g47v3PiVBZKwcOR8b93nUj/LEECOzlWogZfePEEdStMyWuYD27aY8qhEuDrbBEabLZK2UUuf40v157tA9KLOEUfj479PEB0EnPrJ61FkLrBWOCQNYIU1WgSg3b4cPo8ijGk7YilQN8BRyjgMsCpocsw71UyTawUtMMhYOpWo9E0GQr5qVTUeSQmYHrIxbDNfCt4Sp8CN9LtYNcJ4XXvCADkX7EBRRncYR/gz5vLy98ykVdIn+bn/mIqrTwtRcv2XeUmndb4m+va1kdxiLKm+s0MyUSO5wpYZNxaR3sojd8Fu17YU69JkTO34TV0ZSS7otIUuplSt93MI4XHvgtHTjZT6+M2wpXuPFRtYOZhubqLvO8LXh6MBQr3QedLrBvJwF+87RstWzCAYet36azJ6owcqH2BB5vE0rQ7NeCT16lOl814CtSfjXKdollQpPrkpeOW73mBBHhmg0W4eBIBpIOH5XHrnrUyOcP0qpOhWLJW/XNoraUx/FthiEqxbcEeL/Mkn2uKdqVQJrgi5fZQDXk8oLZ+himB1qEEseoqIaiKmpCig1wazakFk+SrtXSBbAco8rdVj5YfvE1Rx+Q2o9yKkCWEWPeZDjvwqz7Q3bJ3BWPoTXqd6/oHE/ek7vjQSizplo2gAb8K5RqMwu8b9a9HiYglnLS2jvIWVanNOravm8bss7NYANPWsIW/iE6HneoJWlRwTcQyL3SMsSh9+ZzA5EYmK1/RJuuX6uYcnDikND6iX61pINiUJEMnK5icPPpqZOBAflSgNAlQstNUBUZokNa9ODi5eMn+ySlrl2lPEWkI+kzI7MACrljpHrmeBCBvcifoTDmE+w+1eREJ94ij7TXuVTZlkl9MF3L+rpmrbLQ+ZXjPdGVeW3p3JVBmhFO2gJ1/YL94rieZIoOzCaDG2RrACJ7R9yIw7QUpDKSCNKEGA481HmDrJNKnikNYhs3y/t54ZfS/d+9uqX7Saxjsb3rrLIZL44+hNeVR9kYe2fTTqrJSXcwW9DaQcM0nD/ZN6DAZPYcnUGVFuu1pblMZzEwIRK8uBN2K73QaSlu0RYh0fjh8GDVGYBERQ0uYcLYQPKxg/JQrYRt1Qh5VLhR28eRUjnPtUwof8uN3APrpmmU5fuPFLPKg8rLioMllzU7dGL2K3pA0b1+lLt8vRr43U91roLQmtVAMsvt/rzSgz5O5hAiTixasft5SvJ/eirlyBSlyMUd6laACZho4JepNInMnLPGP3Z6YzERTKxLC3bomttFSBBY9n2xO9v3E7pSO7UAdTZEO7QhijhCEWPgkIBrHwA7G00IX+frNzpUOi1SG2+rYxkFAlZaFBTTzXbWb15KvBmE+Yuk7CFOv9jxUG4xe/H6/nDFwaoJJXmjZj+nOq9hcnD4ciO77d9bnRxwxNPqSINivqZitp+29q0+RlqxEFCtQG8bNnh0OuZRBmFxBezhZH8WWLMm2RxI6YKaXMWuFd6foxbCJLWGcJWEFucORPriW+3uwmpsDtPHaNXKVYmKupJPRErBdYHXJrty2LQ78QFiVYw/vFat19KuSBZsSZ15zYlomSE456KR7CX793NrFtoQ7MJwYFB5UZvcHQ8GoG5QRZKhGae5kTDrWUjNsmsr0eG9z4QbnP6NQtvuDu7JtuueLATXq82DuEw9KvxtJfWHm0vr4ZEM3LFAGn7tf/DdJO4Y2NIvLVQesPdqdxjYqBsZSUkY14JlwINDMf7MLWulYZFtWYRwfkdGK9cDVPkFofVymiylCnkaHdSz/2W0+eexhgzTXLK/meBrxcUnj6bElMQvabUZIfWPWX/Nqo6oAR7w95yrhm9+sH291PK6VgCGNgyiuoB3zC8cO8DNJ628LMLDoDxTS8DtMt6V0U4lIbpxftjw2BmktiUksZeVDMgJaFOo4uZmBOdJLIkw9kDZssfVua2y22WY3fiXxNLWaFTjHnP18tbKWgWZFDlUR6LBhRcBQ+kSD6yyVJY5U3vkh4hoQ0UDyJczg8XMNAAB0mzqX+pVwBzrXf59SHOED0sDgD4Mvq5vZrp+e8gv39LiMMQNMOYDYWLO2QVDWgKfeWHJtArzYEm4BDz6EuiBP+UH830MOBtwfWVAJCPdnbACTEPQsww+oXxeKFX1Yj8aiJJO0mAlVXdlXvvkRIyRc3chIdIzN+8wyOo+FBKA6KXmVd8NlnJCzRNDB/ZJhb+KSagwoZ3uYyVAx7Olllu7whNPzyZJLj6vlgrYJ+s/tVkJ6mVPJG3P9tPuDhe3Gn/jHMoe/hYZ7DHh+qqVqe9q0FKn52POS0r33x4piU94BkuNDAikwBns3YisxxdjJj4njYHxKSQFPCtfGGTfhAZI09xWg5UPqctBj6ceiyC+W+i4jM3YkxJo7opcmBoa2XpSJGy7zUHGJe06NS7eyClwZAfuXEf4ng2nLVVkr8L6aWq2rpNNUN7q27nUYbo+9+drnWKDkSshxZ7jxCqtaiYz2p3NLqnBkacCWBhdq3xRETVEovaweIlTV2p55C+ewmbPS7S/L4n754bLU4HUUWfM74kX2g4TV/v7KEycNpq24pelHVTBx5WAJrSC8Ws8N/Dy3OALJdrF8bdLT7anA3Q1i7QkI7qyTghNKgQpe1TouqG39rQ0OXA5mS6T48ooiVZITNZL/OHrzIYEkMFdhjfgWFF7LvSdYKf67MS9+D0+7dbxYqKAVcTrQvQ63u6O6fsRuf+BK36RP8wUB0rbfHdxVUCclVLFZR+9fFdXngEyOP15FVMWERDH7LkbywolLU9h1vuVatnGXzoHDl8D8OXHe1JnP5ay/wt1EmB+UdIUL0ZzX8TkJEX8qbj5mxb6qxW+pfUxeohKBsc3OlXdteUJnSAQ971sLXDQFr+eQeLyEAKVlcwMIBObgN/lkXoay6/s1VA5vJ5UL4+Km04EraKNbOpr6TLRyhLDXpJBnnzeUa1iBr2Inc3xiG7+9Itgh5pXIY+eP29iNcGT7tnGcC3GIh0acvoJYIqQCvOYSlYnyoMWAf0C7FT1hNUnp0HmbPTSvuC4EjQtYQdD0361NUPLOq0odWUtzw9JyelLsr1Sx0hA0+fFfmuNgt1br31B/PApbuBLwaaltJfJUg1pGhaoXFQp7cB8cjDCquUOjz5ileIbsv2W3iXzZFofqmZNrWl28Jx5cXxXqUTe6qjc2AW21niF217GjVKU+vtA4ytgss6U0GNhBSHHP2JZeFCBl3ypFc/YzyvqNMm0xBF+KAzxuUKG+qV9ON9c+HcNMuAIGc+hpVpOIJ8TUePcoiHshCw1QwA/4z4qeRI7iZilffu3QHGUWxOnvXIa/lEupPYjAW0Sx7VGJRLoeraAKSQqfLY3e7w1n7fWmbuXu1mftON6ZczCZQJEENPAbOD4tPMMfJ4BJ5VTlENb3xEZBCw0X3rXccZ+wt9DtOJjDlKv0DMZLwTWpzrBxkiz8fLInRVYhYKEoQuTxhXOw2QFUSfnyc3oZTPsSLl6ZLhfsugPtvYZ9ce28LihsIZ/rNfUskJjoc1NTo3sgS7JiurwEAmptWtIquiWv7hTGjf12HoXmoGttn3Q6HYGUCrOzl/aQc/1AJzaU1C4Ze2p4gCI2aE7H2S+bKJsQp0jCwJ40AlDKzuHQmFtTCO62eAoJOGg8P7/G7s8159D5pfkCnigK++OGgMpRim1qh091slnAnlPQyfCPLgC6MZomQPX04BkSmvcCaOKohqK3aV8dGefUjT9WULkEd7YNGWw3vKyhHevzGC35+vJ+XOgMrzG2WuKRG2LSAm0jkcZWF6OgZwZwHckKcgBH9rVumPrOgiT0KKgZIt6pd8uhyYDEhhBRZt0AEfgkus6qjfjWjrhpBfjYvGfk5AsEq+KX0LrCt0MCkFxtjmZmbiLc1SjDGMkkOR9iDVf6npUZYtR3ScJzQtJ7KD1Vy45JWvpi7quXsvsU3Q99Pb1MOke1WvfArqLnxAk3IIQg/mNcQs02XxnJqyJ+w3AaLEoQqTvlXicYkIwR2giCAn8EkipHj6gtRrebWi2eJHzflJLguz6QNrLqvIvqVa9qUmVmrawG/qoSuI/fxPBLyvIYR0jW/2eklWRm0ginFLjC0DASWCotmoGydN7+g3Y1v77PGpRWO8x8DcDT7QxhUufX/lUDZGjmGq3HK8uBktpBeqG8tl0WzMD04b89MANRyL2sTtlgFZiFv7Na/C2kIN8hmGg0d5StRUON0lsDoQDLm6GcoZ5P984XngccTwd+Eo/y5MW5nxo99Vf9F+TfIKB7sKRrbV1Dfm09mt2MDx8OOMOoeBnUSJZg82EaVJQ3JpYEVQe/IG/TWgaZwXfWYBdoEnz5MKxBR5xWUewlplGku4fXQRtQ6nWpj57EAYrZoUSSc6P1kJleWSXF0KG4rz6hTZAG8Y1RBgvDbT8H+UkUrrnjXHkxvll89SAEXpAOGpsrXESVn+rZ8Z3hpLcFYg8nt9y/8CwVt3crVyrjN2M3V8zSrIUs4TAUxXD0fWOqalv5VFPMSeA6JennW4eVW7/P8zMG7Nmr9BNIb3j6edFHDeLrig2zcL0J05oDieIWlWZSV9lehucs6+k78OONC/nFDs2tQbaUFOVKCkzbsyjVsbSnEho+nbHnUww37+arvPuj/IfM4DKbnS1S1wpS/APENWVEty4sLX9kbBD8h08znYqMr8NvM2t/oDr73Ru/goWbMAev0ooRPNJ4VeeFH3MhE1E+awor6WAdIGOL+dy/VQeskpBvP4E7Xl0P1bzxRN4+/casv91DA+2U8Vrv+x+SO4kzUji9a+YPJe54cksf0twmnBLCqEHrsLjdq8Efi4/3Jht7W6NfjGRRtaizLd2Z9xv+3K+Uy9ksHJIhP7+iYYTIQXLgJakLeU+6v1mv5AOSZwP+R7FJrC0i0XYs+hWEWKWzh8oM+/JtIHpH0adeamd+BcHwu0pOXKot2VvI3B99TFgE0bi7aG4EHFN5IaXmDtzTIz/4wQq0DFCjZvTuZFPqfm2PNHqvq2UPU9VNLWLIUZa218150hENhovCQLqhg97VJ8vJaiyoKgrNfzO21x0QT6GHJ9lr/LR6mPptH8uUu31GIhRuJKgxKPyXHaECGLX46bNSrn0qouH/KqY8pvSzDioph3pq3ITJ1InT9FC9jEp473hNVld1enIm7wi8RTABMIITMb9nrEFoW/Oe4PwMuPnhKe7I5j4rr5HpI4WlBMS1N0PslBUVGbYWlwK4UY9GFbAq22MYEs5h2U+PCU5b0qvo8tTYQXqtLY5cORTLW3vAvzXEGlS1CsOwfOflLomkmAhUAjo8KL7XNQT/EQEtYg3w/u+/OjyBQgCMQjq9hur7sT91gng/xH4EAyY7ITJBN3K6TVOKV6uS4z8xsnpPQLqWp5zpWesSQRzw3sPb2FCgPQqsuFjVLdmYEpSNff0EqLq2tYALoHd7/z5InQfqMlBVoV5AKCqHMsnZ5eRM8GvTycQ8QLmb+nLi+9ACj9QnZyYRXMbNWeQ2xwhGlbPWq8n84rLaDkjzd7vachuNVjWP1sIvIW4QMY0h2BkpmAR//IvZKfqeton3lYc1O2KaEsbih8wDEvnSL335wkMcPiibgkmy2KwpqihUgII1eCrrqfXbwefoupGGq1mj0LubuUqSh9+SbZthOn/XF+0cWgksR0acse4UJuDpF1xKlr+9hldh0vt+RkJLn2ni0nGuvpv9z8qn5whSXUQrysmPnukgz0tQmyWX/31b98cVV85TKnEXSF9nIW+jIh4SmcDAhdBFfg6KZVoNEdngtq0CkcFPLot3SxpKssCi3v57SYa7Dr9Mo7zDsarqukIpfnxWQDyzJsNLERNgRzrgYSkcaSslnb6tyZl5IDPB3Vd5eWI6+18emyblvrwndaiVR5jAcyWc/jchn2VbFc5UGB4ArpBryWW13YDoYvIwL8bYKLXiIUgD80WHfiW4RaRMMGoz/mREplDGvC1rNX5TYfnqQCjAu4lDBUiSwNJs5WWVqP2IZUEiYxYxFa+G9NKmhWyD9xcY2x1eHVce4wjaIsAGiwzAK1Q4CU8B83l+A63hdoymDzDSQY59i1EPaxdNgXQbPo6qWmLfbnro+iNoARwHKhKOFWpO8dJBQs6mxNEIKPxUgI1OTyIJf95rElQ00FY+3oJlSbFHmzCNd9mXZXDv9ltDO10v8v+IcF8QA9U6gQftJRTULLYPbnFFcMtRYOKu5YQofQPT2bhUV7B219QONAOGC+AG70t7ZjgC5Nn99weHCfBFz0XH2Ac+EAxX4zV/cdt+mwOp5Jw8SZJWjGK3q40IuHKRFpO9q4synDt9BFufmXglA9DhErTdWWxjLnM8VqMoiglGbOrbJ3ZJHy4US9cd0+VETrhR8DnPpl8g3hMlVRkGOPV4JbNzhQn8YX9lBaQnMupLBna69C5zqY7Jk565T2PDOJXa+csC3nSLBr7Yg6SZVRNIo5f9GE1xR8p5WnhPYsJB3GKM2gNHtRGkc9cZO2uenEiLYsTjcj/fvMpNYaPqI8wKMAvpYLmapRNFsOaWwK1yVnmeN1FeGSbo+NspbPBQqibKDYndL/zJB9FRbRyFx0/yLTM3tEIRPwPu7HoQA2OdcsFGjHa3g2hBRroX295zytT4Gu1TkGOCzqjKNszMlOT2JE+CFVVbginKTW7MI0UpZnjNObzlAGG/tsF/0bwEXF01Uen9ZKlwj4uvwHrlb2ut6eFepK3LB/TOQvgWm8RmuanHk1z+9qwvs3CRXp9V2snvoXKcaW/etPQC+XV/ryILAppCCZySbymu3kNaAKVE6r5M9B5z27D7pYRaxQYcwDwZFuJvfee0GfOosqQImgHbqOwwq8Qcm7O9v+4O8Z1RUxdaQ9YV41o+e5SogSIBkCIiKj73AJ96UvbSA7gnPTE8a7b8Q3Dcog38QSth7YWmOGakmSZ8Qbe3CHOAK8shlYYqZCiCottXFvn96aNvDZq90/uiVtNS84+0h+5tVtcx6BnV4UjdRKuBfwhAoHWc+/Yk/UWeBzkdfAXRB7QLzGIuV8c14tj9Vf2kPyLGwloaJx9B76kZzTcpYnanUsolIXUQsTdLgfmjpXXObGpFhySem366+4zyYaMfOjUaPEecHy7k0hXAJstUk6X+2Qy8f323WdyNjfdcaKim/3svr/z835t5tMtXi8dwQa5/8a6yZNyZYwdeQ634lNa/7s6Slv/H+zjkYI5aDzEPP2qdU0X83CDWuRdC37RoapbkcvHKscpaXY68AmZcPSWcRy8EKOfjqTGJPSR/TQ4cA/vvFVHWbXEeJCnTuBW4VJzTqB0hswx8PUhClmcvCwqh8ZPcdA6xCzmra76iasJi1r6N35u+/6aS7m2afLzzhr4UffAnUehVtHuQSJCUZNrvuty/ET2zI+snqTZBQunc1Dxs6MdA/qK9gWkWpVJZLcaP58xScNkmngC7MJ3QIe9GSYJWYlQvFNH40slxoBEeMgXk03Z7R8cqQR6KiUGKkxNjnMsJ6BXbQdrlQTV/q2rXq3JhoFzNKEDgxUqaEZ+2gO7Fw89EbCxkyIS0s7eEe9uRbejsKA/xqinByPujcaTEY6q1O/ovQX4dUc0zf53LmpukKP3RuAH6//vN77YaQ8924M62iuoSUqO2Ca3zbID2Hl+i795DuyOdURPhHxeFvamdXAqQStUXc2g2176Nmg/ZX7P0a0g4r0KLrkBPgjFJEWlWmD4RvrhpSKj8c3eILGOAoRfTUYTRpojKxcPqxTLxbyZ7UEhwh9uX6oYKgrOF02X/jIU4Wx2rIdysHR0EnTQXAq3aL3pyh/gw37wWVx4JrNj9viomFSo9WSCgL2NSLaju1IhUZSUH7J1VCN3s7jpxaQq/aZcxrh8xQpNfjVW9Cw53xI19goI13M0hErFk6U7S00NxPdnw0BrL+vZzeQA3KPERknnsRQhYH1RHBP+yd3DeHGFzhNHqjFpTeJ1N2lE9fxKom20HeFGpeqvRCYu0Z4HJqMUPlpk/GocikCjfn7E4Sllp2G7v4QVZIeRIAot1Z7WvrOUQfweZjLYk8fiGRp4Vn8VSr86YjS491GQzs8P4p87uw/swh4d5nXtAq5DGV5rpAZb+IYGU6MH8mpbz9BzwBXf9S9n753hOut5zB4mpULf5CClFNhQTEOZ/aYybpHrMuBj3+HLk0Ij0Cg6ifwrafS5sxh6ImLTyBZA5aRmb2i6RVLpImskDulKjHQMoOmvu52v7n7nk5JD1PquwyKd8URO9B1NARdrZvsNI378A1K0icCAgckMU2hMCVUPvOyWKxlhE28rQ96EzvTA1d/n7i/Kereped2jE8ul4HYR7P1nIzKnz8S/f1HT6OpFJvghY+jqcNlGNsb/GWgi0SAhr/wmNAzKI4X5fOYN0q2geVD8dNhTkS5c3w8083BG8skhRLDbGQTwF21ucCJK3RQD/fN/CsJogYFvM6zvd4nOOoZhoGqnXFx0hdUMfP2nefq9XAQ1JuuGDESVytXKXiXFFsX5cYo459AKuJmwfhaYx+BA8zQ+biGy+g+cAlfRjmiTd3QUWDGn4WP55grTRX63B4LcsRsIxtbEXSeIKaa38YITZjIfLmik94N9ufUJFD3aREJRhrlmgwL/pStNwcILM4pKxBMaIHFmy6oHAOcIFMmwapTCTAzzkYQGxQJMrDLAJd1J9Jl3CsOu94WJXgvx34XCTPEBf8FMplSoY0qBgZJM+z/GTjkZT1twouNR73tIt0qGn2ZFsI4SCSBEYHx1x/KRNlSpFXeLkwY2RP95zTvmtmLiV62TUR7bHHChdbiq7efgE22fuyl/MnUKQioHe4XxGsd0uMrtmS6lV9E5jIm1USZlGpy311DCKSViLXzp4G78gM5/BYcRSHX54orxppY+yJX9ruEb+sO4jc5xnhXrDsbNq//RTt8cW3c/fU8Bb7kT4UM6KxySo3EReRbn4Ebex/YYHkWXDq1w2OoebseEPd0hzBv1q78YXh8pzPSmiUv3INVTTI3H0OilDvp9korhDC0UZM+c+stIGNOW778ygZKtOBf2qx34f8dkxoc9yg3GHmfZ8d3zndpdA7RD2slh8nBhtUtkRh8SxIZ5Ab7awW39gB6LQX31Sg4HbbASy/sI/mqa9P9f/pJeuj2nV/Ji0un24orBZokXZ+nZ/lc5mEFUyTpezZBqDoT9kKelNnlbGBVWYZAeMRLTgMR5+p5+nn2P1EQHae89N3EKuVXV5Py5w0yPrBt8jV0yzaENegBGrv+gO8hw8q0dKSbjoaDXSfyeUvChsOemDLC+wGmps7h/9iN2vA42B7p1PzVBiy0YeU0Gdfth2oviOrMifENewOiHT+wPzeYVXMWH5oT7jVl+cWZ4D4ovm2+qd+2Ae6ebZ22JPy0oEOip+/Q9dz3AQbbvkmioTnL+IbcJiIVCnnM2wIADmYhOrvYu/7C0mr7kOPqKMW1N40rs3neu03gUMA8r6rBS16HxhI3GcFosBJDntm+QqmwS+nygUJwXTnZKzk5adLx5yP4bDlCB8OfpbwZp3nd9ayr8z83n8QMR3WZ5AZINEyOpZKlzGFIfRocS3xTPQcudbc2TMsLWsNeIk5Fn0H/5pkFeCMquN4qhayflVK1EQ1Wwkifzur/DF6K5iAzBak9mWqyM12009O3zLxzTs5Q6NqLUjtSS+cuCnWqsjWBOQ4US1SWzFibJhst2uTo9Nfmipbv4bXFl5AwHgSFclYEm0zLVHmzwK9wBz+zJE5WP+uLSgqjWcA/hxhlSaDcMLi0KEKoGCACP/8TUT7tky+0egX2551tixsCw8fcPOJ35e/V33KvuOzxV3AYjM7Y52NzrCVl5ypytCK17Zh+xpnN+mt1z+45q8JxNCWFj28FHOiEUgSh5K6P5QwyQ8dij4mHAg+kzcXJxv3kxX9A4d3cPgm+T+IFM9N0kdJ+0IPDcMaIG5p8QtqWdnk03LKkiAh6W8aQbPPU03G4seuWxmnBRyr/evXmTCo2ge9SmOCtYjTLEtex2+97Fw6Di6kLKv9Ng195R1OJMHP5Ko1Uewp1HuvRUC++9u+lPnK/NNB6K72Mz0JgC0a1KSgGkWSH0qy90mW5eJ9z5+ViTDUo5XMUOvTwk1a0Mllwqkty9a0VuYtpNHma1Lb5OWFgew5ySnlPqeImX/81+aESnkNINhzFr8ta1NPnGmhcTEWwksa77i3BbuY5nk3IHzQi42FDXB4GNoLih3mNrx+ozf+CUZZXWEiiUyQvND/Ah5qK9sJNgofcCj3EAVqxw0dLhzoyXy7t3/RKRrGG0kobbuVjw0CZI1S8U8SIZ28V+uGLT3s29oZ3koI8W/xYyWF6T8p7sGrRDNdNSRppEHZ67LaB/UouXeelcK2bav1Utybvisj+zH3edl8vnA46cJaLArzXgUphcQF+lVJLx61aeTYR2wwv7zOMJd/LudhJ6zcnyEkDbvsw7CG2wEeFnPS0FIubhU8w6ZhsrmW0GnOOiCwhGWvNEHrSxo9PpbQNuRvkpdSoQYq/QHGGbOMUHcfljCD+HBit7QqohZjYdZ9PvLFs0xLYDjAAoetfc3QVKzzMla8oFwn157WAb3NB2t3WYAkClpE+X6qNUVc2uU2XcJtb/HVPR5Bs7z+JRA4GwLu7cLuZgbwzZzYVX3Jgy+ZNHKxso+UTZl7sHCxMYQFOx5aWC8nQzHyUgj/iJq4sMzsfonElyruU3fxe3yKS4ngHes8euiylTwBFuU7zE/6XpXF4pwRxGzB7FKJHRLschmCadJEI7seYJ0MmT2BThjTfPjXE/2Ga+3RlrVy+IWeO9A5VLYQt8dXJj/sfWIyxQ9QFFt5o9psJVyYemVwiW1omyPJHzx3qgOYY7q020Rp0j1QG1GKcc7pAxgUOOUgaaiZMHQ4H25uazKu0RtjHtben1BwVvL58SFc2AUxPu1QkRJAFRsDGZ1gRuSnO77I4GMjjPxPlLmn/VNj7vzqFEibRexVHlBgqNnhWLMKeP0X5Pe3nCCuQYSVrRBdL90OliGKBQ0buQ5cWu2/5naNK7OQ+qZOJnc8ao1Tfq/LytQ1K1+zL9J2jY6+AtbYfAWjB7asYcEnN/zX3Clc7EPNZowK05xbdyoNRGPHPJY39yvUER1Oiv8Kud88Ci9+zqClLXl+7xelKjT0Zd0Ejb527LECZ/Y3kaMdlR0dLIr49yKzZ4ebKIsGdakqkh/esxvhGlr1T7GfixlgXPrSK0/8X4TivmGj9QCxJ6/OVn2hOhdbCTrNYMf6sOYLx80CfGDuMvg2jIWt5cKEoSLWOg5hO+WxQUVlwLESEWu90FwMxeftSHhPDuANbyEM8CNeNK6ckkOckHZGsQ0uIp+wwsGtdvKbBkrAotdqx2S2Si5ZaAIAyBB42Rdgn3Sxzsjy1vHj5TN6uLPtgsgfDVS6yJ6MzpgMsw0PUiygO4CKEbobh4xipJI1RHmr4T4zR3M5SJ0H4WCuFdKX5xdwlZdfKQXAvfoL1Y6XFlogLYHFY4lmRbm4gudtI/IISj3vQB2js13GpkBxA3kJm5Yjq1F7cM9GnHNml/mrTXuGIzb88c93vLNEf0YYWfzZElNAr+VgBzByqNwsjXwtUW0iuGX9ax9c6UF72garkZZNoFlmHwR3+bBNlVZZZmwJtlcAAKnaTR5qs6mOLJL+SMFCEt2H5lTBr9mSCfy/3IrNAGRLrogJxduetrGZCTTtKlXzQwjBlW6jbqxKVKcDSuCIRTahYmxN+do8NqABvXSnnVa+BDSmsqczEdkqrXdh6xjQ/exlgDyNd36w2ECeUkUYrdV03D2REYpqmmFk5mVFIz8sXwjEnSpm63IgWPqQFxHBZa594j93GMg//TN5+rGRqSz8hsKhltHy5Upj7kqediSuL24HGO9oM7TRSJhTlcFd6BsDWmN+AiMqw+trXrfrEM70c2rWvvGF9JwzM+xsNBF4P+IUEQELVSjNZ+dPqc8MNpvoBf+twrsWS1rJ+Ha+u9a/KyBdjnfeiLja+8NwttTpXEhW+OxivDSTqyXYxi0YZIioLRe9d6oswIveVDEsxRIxfFo41MeCmnzktqb7X8S66rDXMkffFS3TtFSQ/P5GbJXXKnusGKrekN6rduf8r4uNfNc7haXLodmlJWO2d90IaS0cQNX0q1NczTDqe9TAA93U0KhBg3iEheSu7sz12P3Z+xmLtnXPzRrUxt3QvTgcUSSr7ZnJGYxRFMUd62Ms/9SdCFo6YSHgqLU2DlNC2CzrBcxRtlUmMiU0rUU+GwiHw4Pav7pny0cz4MLauP5DTGnkU/w8FMUQeIS/aEx3YUEJd+6TIdIyUblF4R3Zh3aXI8x0erJdaQonvS2ElKEPuGSv0IMnoaU4+48PtLpH0gx/lFQ4aqri4Wa8EgT056LRy8SveMtYubMvNhll4WEbtOJhDjdaO66SEyLldhSe7qEyHepAgNSb257tW/8t1rpHOyvN1i9AxSorxjcPiyGRIRRs7eTADTB/W9MwLzUGmNPOAAAA=="},
  {"id": "birds/parrot", "ages": [2, 5], "emoji": "🦜", "color": "#1f4a24", "words": {"en": {"name": "Parrot", "line": "Squawk!"}, "pa": {"name": "ਤੋਤਾ", "say": "Tota"}}, "small": "data:image/webp;base64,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"},
];
