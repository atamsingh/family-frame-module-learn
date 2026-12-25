// The server half: which languages can be chosen. Run with: node --test
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import start from "./server.js";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const ask = async (server, path) => {
  const r = await server.fetch(new Request(`http://frame/${path}`));
  return { status: r.status, body: await r.json() };
};
const library = (languages) => async () => Response.json({ version: 1, languages });

test("offers the library's languages, also ones that came later", async () => {
  let asked = 0;
  globalThis.fetch = async () => (asked++, library([{ id: "en", name: "English" }, { id: "pa", name: "ਪੰਜਾਬੀ", english: "Punjabi" }, { id: "fr", name: "Français", english: "French" }])());
  const server = start();
  assert.deepEqual((await ask(server, "languages?q=")).body.map((l) => l.value), ["en", "pa", "fr"]);
  assert.deepEqual((await ask(server, "languages?q=fren")).body, [{ value: "fr", label: "French (Français)" }]);
  assert.deepEqual((await ask(server, "languages?q=ਪੰ")).body.map((l) => l.value), ["pa"]);
  assert.equal(asked, 1);
});

test("without the library, offers the ones it knows", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const broken of [async () => { throw new Error("no internet"); }, async () => new Response("no", { status: 503 }), library([]), async () => new Response("<html>")]) {
    globalThis.fetch = broken;
    assert.deepEqual((await ask(start(), "languages")).body.map((l) => l.value), ["en", "pa"]);
  }
});

test("doesn't answer anything else", async () => {
  assert.equal((await ask(start(), "other")).status, 404);
});
