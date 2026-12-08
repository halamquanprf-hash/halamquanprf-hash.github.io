# Dark Room Gallery: site source

A walkable 3D gallery for black-and-white photographs. Static files only; it runs on GitHub Pages for free.

## Layout
- `photos_src/` the photos to build from, named `NN Title - Place, year.jpg`. `NN` sets the walking order; `00` is the hero on the far wall.
  Not kept in the project folder: the originals are on Quan's Mac in `Documents/photos for gallery` (no numbers in their names).
  `photo-order.txt` lists the order the live site uses; `dist/assets/photos/photos.json` maps each web copy to its source file.
- `site.json` name, exhibition title, subtitle, Instagram handle, page title and description; `music` (path of the music file in `dist`, empty for none) and `musicCredit`.
- `tools/process_photos.py` resizes and sharpens every photo to 2048 px and 1024 px, strips metadata.
- `tools/bake.py` lays out the room for the number of photos and bakes the lighting into wall and floor textures: one picture lamp
  above each frame (a hooded line of light on an arm), the shadow each frame casts, a spot on the title wall and one over the bench.
  `src/light.js` repeats the same lamp model to colour the frames and mats when the page loads.
- `tools/process_music.py` makes the quiet background music file (see Music below).
- `tools/build_site.py` bundles the JavaScript and writes `dist/index.html` (the real site) and `dist/preview.html` (claude.ai preview).
- `site.json` `siteUrl` (for example `https://name.github.io`) makes the link-preview image and canonical address absolute.
- `src/` the runtime: three.js r170 scene, controls, labels, captions.
- `test/run.cjs` drives the built site in headless Chromium and saves screenshots to `test/out/`.

## Rebuild after changing photos or text
```
npm install
python3 -I tools/process_photos.py photos_src dist/assets/photos
python3 -I tools/bake.py dist/assets/photos dist
python3 -I tools/build_site.py
node test/run.cjs            # optional checks; `node test/run.cjs share` remakes dist/share.jpg
```
Then `python3 -I tools/stage_repo.py <repository folder>` fills a clone of the GitHub Pages repository: the site at its root,
this source under `source/`. Original photos stay out of the repository.

## Music
Chopin, Nocturne Op. 9 No. 2, from Musopen's Complete Chopin Collection, released into the public domain (CC0):
https://archive.org/details/musopen-chopin . It starts when the visitor enters, fades in, loops, and the button in the
top-right corner (or the M key) turns it off; the choice is remembered on that device. Quan asked for it to be "small,
almost like ambience music", so the file is mastered quiet (iPhones ignore volume set by a page):
```
python3 -I tools/process_music.py "Nocturne Op. 9 no. 2 in E flat major.mp3" dist/assets/music/nocturne.mp3
```
Only use recordings that are free to use (CC0 or public domain). Most recordings of classical music are owned by someone even when the composition is free.
