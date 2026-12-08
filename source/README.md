# Dark Room Gallery: site source

A walkable 3D gallery for black-and-white photographs. Static files only; it runs on GitHub Pages for free.

## Layout
- `photos_src/` the photos to build from, named `NN Title - Place, year.jpg`. `NN` sets the walking order; `00` is the hero on the far wall.
  Not kept in the project folder: the originals are on Quan's Mac in `Documents/photos for gallery` (no numbers in their names).
  `photo-order.txt` lists the order the live site uses; `dist/assets/photos/photos.json` maps each web copy to its source file.
- `site.json` name, exhibition title, subtitle, Instagram handle, page title and description.
- `tools/process_photos.py` resizes and sharpens every photo to 2048 px and 1024 px, strips metadata.
- `tools/bake.py` lays out the room for the number of photos and bakes the spotlight lighting into wall and floor textures.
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
