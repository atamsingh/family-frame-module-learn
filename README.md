# Learn, for Family Frame

Big pictures for small children, on the family's wall. Tap one and it comes to life: the cow moos, the teddy puts on its
socks, and a voice says the word. In English or Punjabi, for children from 1 to 6.

![A tall page with a video of a cow, its name in big letters, and four round buttons under it](docs/page.jpg)

For [Family Frame](https://github.com/atamsingh/family-frame). The videos come from the
[Learn library](https://github.com/atamsingh/family-frame-learn-library): 82 cards in animals, birds, food, clothes and four
rooms of a home. The videos, pictures and voices were made with AI.

## Add it

In your frame, open Settings, Modules, Add a module, and paste the name of this repo. Then choose for each tile:

| | |
|---|---|
| **Age** | 1 to 12. The tile shows cards that suit it |
| **Language** | English, Punjabi, and whatever the library adds later. A card without a word in your language uses the English one |

Two children? Add two tiles, each with its own age and language.

## What your child can do

- **Tap a picture** to play it. When it ends, the next one starts by itself.
- **The big round buttons** go one back or one on. Tapping the video does nothing, so little fingers can't skip by accident.
- **The arrows in a circle** stay on this one, over and over.
- **The speaker** turns the sound off or on. This screen remembers it.
- **All pictures**, or the icon on the bar, shows all of them to choose from.

After about five minutes without a touch, the wall comes back.

![Twelve pictures to choose from, most with Punjabi names](docs/all-pictures.jpg)

## Which cards you see

- **About 12 at a time**, picked at random for the age.
- **A card that nobody opens for 7 days makes room for a new one**, first of all one that was never here. Cards your child
  likes stay for as long as they're opened. One that only came by because the last one ended doesn't count as opened. With
  the round buttons it counts once it has been on for three seconds.
- **Nothing is made for children over 6 yet.** From 7, you get the cards closest to that age, and the tile says so. When the
  library gets cards for that age, they appear by themselves.

## Internet and space

- **Each screen downloads its own cards once**, about 50 MB for an age, and keeps them. After that they play without
  internet. New cards come only when old ones leave: at most 12 a week for each age. That's also true for a phone or computer
  that shows the wall for longer than a minute.
- **They go straight from the library to the screen**, not through your frame.
- **Without internet**, what's on the screen keeps playing and nothing is thrown away. A brand new screen shows eight
  pictures that come with the module, until it can reach the library.
- **If the screen is full**, it stops downloading ahead for a day, and fetches a video when someone opens it.
- **If you remove Learn**, the frame clears all of it. Only on a frame with a plain `http://` address that isn't
  `localhost`, the files stay until you clear that site's data in the browser.

## Every size and theme

Drag a tile to any size from 2 x 2 to 21 x 20. A small one has one picture, a low one a row and a narrow one a column, and from about
12 x 8 all 12 are there. Cards that don't fit get their turn: one picture changes every 40 seconds. Small pictures come without
their word.

![The tile in some of its sizes](docs/views.jpg)

<img src="docs/themes.jpg" width="300" alt="The tile in every theme">

---

## For developers

No build step and nothing to install. `views.js` draws everything and does the choosing; `server.js` only answers which
languages there are.

```bash
node --test
```

### Where things are remembered, and why

What's kept and when it was tapped is written on **the screen**, next to the files, not in the frame's `store`. It describes
those files, and every screen has its own: a tablet that was off for a month has other cards than the wall in the kitchen.
If the browser throws the files away, the notes go with them and the screen starts afresh, instead of believing in files
that aren't there.

| Where | When |
|---|---|
| The browser's cache, `module:learn:cards` | On `https` and `localhost`. The frame clears it when the module is removed |
| A database in the browser, with the same name | On a plain `http` address, which has no cache |
| Memory, 24 MB at most | When neither works. Then nothing is fetched ahead, only what's opened |

There is one set of notes for the whole screen, with a set of cards for each age. Tiles with the same age share a set, and
all sets share files. A file goes when no set needs it, and a set goes when no tile has asked for it in 7 days. Windows wait
for each other with `navigator.locks`, or with a note in the database where there are no locks, so a file is fetched once.

### Choosing

These are plain functions at the top of `views.js`, with the time and chance passed in: `fitting`, `settle`, `swap`,
`tapped`, `advance` and `wanted`.

- **Few cards.** With fewer than 8 for an age, the closest ages help out. With 12 or fewer in all, nothing is swapped. A card that
  left comes back after 7 days at the earliest, so a small set doesn't go round and download all the time.
- **Swapping is one at a time**, and only after the library was read a moment ago. Losing the internet halfway leaves at most one
  card without its video. Nothing is swapped while a page is open.
- **The clock.** A screen can think it's 1970, or 2040, until it's online. So the notes have a clock of their own that only
  goes forward. It follows the screen's, waits a day before it believes that it's earlier, and counts a jump of more than 30
  days as one day.
- **Trying out ages in Settings**, or a quick look at the wall on a phone, costs a few pictures. Nothing is
  fetched for a tile that's there for less than a second, as while dragging it to another size. The videos wait until a tile has
  been there with the same age for a minute. One that's opened doesn't wait.

### Playing

- One `<video>` and one voice, which let go of their file with every card. A file that isn't here yet is downloaded whole and then
  played, not streamed, so it crosses the network once. Meanwhile there's the picture and the word.
- The word starts when the video really starts, with the video at 20%. Where a page can't set the volume, as on an iPhone,
  the video is silent for that second. Nothing is said over a video that sings the word itself.
- If the browser refuses sound, the video plays without it, and any tap turns it on.
- `rev` is part of each file's address, so a clip that changed is a new file.
- A file that fails is left alone for 1 minute, then 4, 16 and so on, up to a day.
- Drawn again in the middle of a video, when the screen turns, the page goes on where it was.

### Laying out a tile

`pictures` decides how many rows and columns fit: first pictures of 2.5 cells or more, then as many as there's room for, never with an empty
place. It counts with what's really there, so a note or wide gaps make a difference. `caption` makes the word fit, or leaves it out.

### The pictures here

The module has eight small stills from the library inside (110 KB), for choosing a size, for a new screen without internet, and
for these pictures. `npm run pictures` in the frame's repo makes `views.png`, `page.png` and `themes.png`. With photos they're
17 MB, so they're saved here as smaller JPEGs. `all-pictures.jpg` is a screenshot of a real page.
