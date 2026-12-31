# Learn, for Family Frame

Short videos for small children, on the family's wall. Tap Animals and the cow moos, tap Clothes and the teddy puts on its
socks, one after another, over the whole screen. A voice says each word, in English or Punjabi.

![A cow over the whole screen of a tall wall, with round buttons along the top and the word in big letters. Next to it a wide wall, with a bird in Punjabi](docs/player.jpg)

For [Family Frame](https://github.com/atamsingh/family-frame). The videos come from the
[Learn library](https://github.com/atamsingh/family-frame-learn-library): 82 cards in eight groups, for children from 1 to 6.
The videos, pictures and voices were made with AI.

## Add it

In your frame, open Settings, Modules, Add a module, and paste the name of this repo. You can change two things on each tile:

| | |
|---|---|
| **Age** | All ages, or 1 to 12 to leave out what isn't for your child. A group with nothing for that age isn't there |
| **Language** | What it starts with. English until you pick another |

## What your child can do

- **Tap a picture** to play that group. It starts somewhere else each time, and goes on by itself.
- **The arrows** go one back or one on. Tapping the video does nothing, so little fingers can't skip by accident.
- **Pause** stays on this one, over and over. Good for a favourite. Press again to go on.
- **The cross** goes back to the groups, and from there out of Learn: to the wall, or to the home page on a phone.

And for you, at the top left:

- **The speaker** turns the sound off and on, also in the middle of a video. White with a cross is off. This screen remembers it.
- **EN or ਪੰ** changes the language, and says the word again. This screen remembers that too, until you change the tile's Language
  setting: then the setting counts again. Food has no Punjabi yet, so the button isn't there.

After five minutes without a touch, a group closes by itself, and the wall or the home page comes back.

![All eight groups: Animals, Birds, Food, Clothes, Kitchen, Living room, Bedroom and Around the house, with their names in Punjabi](docs/groups.jpg)

**Nothing is made for children over 6 yet.** From 7, you get the cards closest to that age, and Learn says so. New groups and cards
appear by themselves when the library gets them.

## Internet and space

- **A video plays while it comes in.** Once all of it is here, the screen gets the next one, so that one starts at once.
- **Only the groups you open are downloaded**, one video at a time. A group is 16 to 73 MB, and all eight are 320 MB. Before that, a screen only
  gets the covers, 3 MB.
- **What came ahead is kept on that screen**, and then plays without internet. After a group has gone round once, that's all of it. On slow
  internet, below about 5 Mbps, less is kept or nothing: then the video that's playing needs all of it.
- **It goes after 30 days without anyone opening it.** All of them together take at most 500 MB: when there's more, the one opened longest ago
  goes first.
- **They go straight from the library to the screen**, not through your frame. Every screen keeps its own.
- **If the screen is full**, older groups make room. If that isn't enough, it only remembers the last few videos until the page is
  loaded again, and tries again a day later.
- **If you remove Learn**, the frame clears all of it. Only on a frame with a plain `http://` address that isn't
  `localhost`, the files stay until you clear that site's data in the browser.

## Every size and theme

Drag a tile to any size from 2 x 2 to 21 x 20. From about 6 x 6 or 12 x 4 all eight groups are there. When they don't fit, one changes every
40 seconds, and the button with four squares shows all of them. The smallest tiles don't have that button: tap the picture, then the cross.

![The tile in some of its sizes](docs/views.jpg)

![The tile in every theme](docs/themes.jpg)

## Coming from version 1

- **There are groups now**, instead of 12 cards that changed every week. All cards are there, all the time.
- **A tile where you never changed the age now shows all ages.** It was 2 years before. If you want that back, pick 2 years.
- **What's on your screen stays**, and so does whether the sound was off.

---

## For developers

No build step and nothing to install. `views.js` draws everything; `server.js` only answers which languages there are.

```bash
node --test
```

### Where things are remembered

On **the screen**, next to the files, not in the frame's `store`: when each group was opened, the library as it was last read, the sound and the
language. If the browser throws the files away, the notes go with them, so nobody believes in files that aren't there.

| Where | When |
|---|---|
| The browser's cache, `module:learn:cards` | On `https` and `localhost`. The frame clears it when the module is removed |
| A database in the browser, with the same name | On a plain `http` address, which has no cache |
| Memory, 24 MB at most | When neither works |

Windows wait for each other with `navigator.locks`, or with a note in the database where there are no locks, so a file is saved once.

### Choosing

Plain functions at the top of `views.js`: `groupsFor`, `speaks`, `tidy`, `dropOldest`, `wanted` and `layout`.

- **The language.** The switch saves the language and what the setting was at that moment. A page with the same setting starts with that language. With
  another setting, the choice is forgotten. So two tiles with different languages each start with their own.
- **Another language** in the library is one more stop on the switch. On a cover, English has the setting's language next to it, or else the first
  other one there is.
- **The clock** can be wrong until a screen is online. So nothing is too old until just after the library was read over a secure connection,
  which only works when the clock is about right.
- **`rev`** is part of each file's address, so a clip that changed is a new file. A cover has none yet: give a new cover a new name, or its set a `rev`.
- **A file that fails** is left alone for 1 minute, then 4, 16 and so on, up to a day.

### Playing

- One `<video>` and one voice, which let go of their file with every card.
- A saved video plays from its file. Any other gets its address in the library, and plays while it loads. It isn't saved then: that would download
  it again, because the browser's own cache often doesn't have all of it. It's saved when it's the next one, a round later.
- When a video has loaded up to its end, `ahead` gets the next card: its picture, its words and its video. Nothing else is downloaded while
  something plays. Going to another card breaks that video off, so the one on the screen always comes first. Only a video that's over waits, at
  most 3 seconds, when the next one is nearly here.
- Until a video starts there's the picture, and after 1.2 seconds the word. When a video comes in slower than it plays, it waits until the
  browser expects to reach the end, for at most 8 seconds. One wait is better than a hitch every second.
- A video is stuck when nothing came in and nothing moved for 6 seconds, at the start or halfway. Then, and when it can't be played, there's the
  picture with a few more words, and the group goes on after 10 seconds.
- `frame.fillScreen` gives the page the whole screen. A frame from before that shows the video in the page.
- The videos are 9 by 16. A screen up to 7 by 10 is filled, and a wider one has all of the video in the middle, over the same picture blurred. That one
  is blurred once, on a small canvas, and not by a style that the screen may work out again for every frame.
- The word starts when the video really starts, with the video at 20%. Where a page can't set the volume, as on an iPhone, the video is silent for
  that second. Nothing is said over a video that sings the word itself.
- With the sound off, everything plays muted, so turning it on works halfway.
- If the browser refuses sound, the video plays without it, and any tap turns it on.
- Drawn again in the middle of a video, when the screen turns, the page goes on where it was.

### Covers and letters

`layout` decides how many covers are in each row: about 4 by 3, easy to hit, then as many as there's room for. A row can have one fewer, never an empty
place. The names on a tile are all the same size, as large as fits, and follow the tile's Text size.

`views.js` has Punjabi letters inside (18 KB), so they look the same on a screen that has none: Mukta Mahee Bold by Ek Type, only its Gurmukhi. Its
licence is in [font-license.txt](font-license.txt).

### The pictures here

The module has the eight covers inside (190 KB), for choosing a size, for a new screen without internet, and for these pictures.
`npm run pictures` in the frame's repo makes `views.png`, saved here as a smaller JPEG. The others are screenshots of a real frame.

## Licence

[MIT](LICENSE). The Punjabi letters inside `views.js` have their own, in [font-license.txt](font-license.txt).
