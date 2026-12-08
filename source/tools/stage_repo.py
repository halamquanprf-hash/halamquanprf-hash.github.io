#!/usr/bin/env python3
"""Fill a GitHub Pages repository folder from the build.

Usage: python3 -I tools/stage_repo.py <repo folder>

The repository root becomes the published site (dist/ without preview.html).
The build source goes to source/ so the site can be rebuilt from the repository alone.
Original photos never go in: only the resized web copies inside dist/ are published.
Everything in the folder except .git is replaced, so the repository mirrors the build exactly.
"""
import shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE_ITEMS = ['src', 'tools', 'site.json', 'package.json', 'package-lock.json', 'README.md']
README = """# {heading}

A walk-through gallery of black-and-white photographs by {name}. Open {where} and walk the room with the arrow keys, or the on-screen arrows on a phone.{insta}

The published site is the repository root. `source/` holds what builds it: `source/README.md` has the steps.
Original photo files are kept offline; only resized web copies are published.

Built with [three.js](https://threejs.org) (MIT licence) and the [Inter](https://rsms.me/inter/) typeface (SIL Open Font Licence).
"""


def main(repo):
    import json
    repo = Path(repo)
    repo.mkdir(parents=True, exist_ok=True)
    dist = ROOT / 'dist'
    if not (dist / 'index.html').exists():
        sys.exit('Build first: python3 -I tools/build_site.py')
    for item in repo.iterdir():
        if item.name == '.git':
            continue
        shutil.rmtree(item) if item.is_dir() else item.unlink()
    for item in dist.iterdir():
        if item.name == 'preview.html':
            continue
        if item.is_dir():
            shutil.copytree(item, repo / item.name, ignore=shutil.ignore_patterns('photos.json'))
        else:
            shutil.copy2(item, repo / item.name)
    src = repo / 'source'
    src.mkdir()
    for name in SOURCE_ITEMS:
        p = ROOT / name
        if p.is_dir():
            shutil.copytree(p, src / name, ignore=shutil.ignore_patterns('__pycache__'))
        elif p.exists():
            shutil.copy2(p, src / name)
    (src / 'test').mkdir()
    shutil.copy2(ROOT / 'test' / 'run.cjs', src / 'test' / 'run.cjs')
    (repo / '.gitignore').write_text('node_modules/\nsource/photos_src/\nsource/dist/\nsource/test/out/\n.DS_Store\n')
    site = json.loads((ROOT / 'site.json').read_text())
    where = site.get('siteUrl') or 'the site'
    name, title = site.get('name', ''), (site.get('title') or '').strip()
    insta = f"\n\nInstagram: [{site['instagram']}]({site['instagramUrl']})" if site.get('instagram') and site.get('instagramUrl') else ''
    (repo / 'README.md').write_text(README.format(heading=f'{name}: {title}' if title else name, name=name, where=where, insta=insta))
    n = sum(1 for _ in repo.rglob('*') if '.git' not in _.parts and _.is_file())
    print(f'staged {n} files in {repo}')


if __name__ == '__main__':
    main(sys.argv[1])
