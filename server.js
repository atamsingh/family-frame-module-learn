// The server half: only answers which languages the library has, for the Language setting. A new language in the library
// can then be picked without a new version of this module. Everything else goes straight from the library to the screen.
const LIBRARY = "https://atamsingh.github.io/family-frame-learn-library/library.json";
const HOUR = 60 * 60_000;

export default function start() {
  let known = [{ value: "en", label: "English" }, { value: "pa", label: "Punjabi (ਪੰਜਾਬੀ)" }]; // until we've heard
  let next = 0, asking = null; // asked once an hour at most, only when someone is choosing

  const ask = async () => {
    try {
      const r = await fetch(LIBRARY, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(`the library answered ${r.status}`);
      const languages = (await r.json()).languages.filter((l) => typeof l.id === "string" && typeof l.name === "string");
      if (!languages.length) throw new Error("no languages in the library");
      known = languages.map(({ id, name, english }) => ({ value: id, label: english && english !== name ? `${english} (${name})` : name }));
      next = Date.now() + HOUR;
    } catch (e) {
      console.warn("learn: still using the languages we knew.", e.message);
      next = Date.now() + 60_000;
    }
  };

  return {
    async fetch(request) {
      const { pathname, searchParams } = new URL(request.url);
      if (request.method !== "GET" || pathname !== "/languages") return Response.json({ error: "Not found" }, { status: 404 });
      if (Date.now() >= next || next > Date.now() + HOUR) await (asking ??= ask().finally(() => { asking = null; }));
      const q = (searchParams.get("q") ?? "").trim().toLowerCase();
      return Response.json(known.filter((l) => l.label.toLowerCase().includes(q)));
    },
  };
}
