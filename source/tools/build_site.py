#!/usr/bin/env python3
"""Bundle the page: app.js, fonts, index.html (the real site) and preview.html (claude.ai preview).

Usage: python3 -I tools/build_site.py   (run from anywhere; reads site.json beside tools/)
"""
import html, json, shutil, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist'


def main():
    site = json.loads((ROOT / 'site.json').read_text())
    subprocess.run(['npx', 'esbuild', 'src/main.js', '--bundle', '--format=esm', '--minify', '--target=es2020',
                    '--legal-comments=eof', '--outfile=dist/app.js', '--log-level=warning'], cwd=ROOT, check=True)
    fonts = DIST / 'assets' / 'fonts'
    fonts.mkdir(parents=True, exist_ok=True)
    src = ROOT / 'node_modules' / '@fontsource' / 'inter'
    for sub in ('latin', 'latin-ext', 'vietnamese'):
        for w in ('400', '600'):
            shutil.copy(src / 'files' / f'inter-{sub}-{w}-normal.woff2', fonts / f'inter-{sub}-{w}.woff2')
    shutil.copy(src / 'LICENSE', fonts / 'LICENSE-Inter.txt')

    esc = lambda s: html.escape(s or '', quote=True)
    site_url = (site.get('siteUrl') or '').strip().rstrip('/')
    share = site.get('shareImage', 'share.jpg')
    if site_url:
        share = f'{site_url}/{share}'
    handle = (site.get('instagram') or '').strip()
    url = (site.get('instagramUrl') or '').strip()
    insta = ''
    if handle:
        insta = f'Instagram <a href="{esc(url)}" rel="me">{esc(handle)}</a>' if url else f'Instagram {esc(handle)}'
    public = {k: site.get(k, '') for k in ('name', 'title', 'subtitle', 'instagram', 'music')}
    if site.get('music') and not (DIST / site['music']).is_file():
        print('warning: no music file at', DIST / site['music'], '(run tools/process_music.py)')
    values = {
        'page_title': esc(site.get('pageTitle') or f"{site.get('name', '')} · {site.get('title', '')}"),
        'description': esc(site.get('description', '')),
        'share_image': esc(share),
        'name': esc(site.get('name')),
        # with an exhibition title the name sits small above it; without one the name is the heading
        'name_line': f'<p class="name">{esc(site.get("name"))}</p>\n' if (site.get('title') or '').strip() else '',
        'heading': esc((site.get('title') or '').strip() or site.get('name')),
        'subtitle': esc(site.get('subtitle')),
        'sub_line': f'<p class="sub">{esc(site.get("subtitle"))}</p>' if (site.get('subtitle') or '').strip() else '',
        'instagram_html': insta,
        'music_credit': esc(site.get('musicCredit', '')),
        'site_json': json.dumps(public, ensure_ascii=False).replace('</', '<\\/'),
    }
    tpl = (ROOT / 'src' / 'page.html').read_text()
    for k, v in values.items():
        tpl = tpl.replace('{{' + k + '}}', v)
    head, body = tpl.split('<!--BODY-->')
    head = head.replace('<!--HEAD-->\n', '')
    extra = '<link rel="icon" href="favicon.svg" type="image/svg+xml">\n'
    if site_url:
        extra += f'<link rel="canonical" href="{esc(site_url)}/">\n<meta property="og:url" content="{esc(site_url)}/">\n'
    full = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            + head.replace('<!--PREVIEW-->\n', extra) + '</head>\n<body>\n' + body.lstrip('\n') + '</body>\n</html>\n')
    shutil.copy(ROOT / 'src' / 'favicon.svg', DIST / 'favicon.svg')
    (DIST / '.nojekyll').write_text('')
    (DIST / 'index.html').write_text(full)
    preview = head.replace('<!--PREVIEW-->', '<meta name="claude:viewport-fit-sides" content="cover">') + body
    (DIST / 'preview.html').write_text(preview)
    print('built', DIST / 'index.html', f"app.js {(DIST / 'app.js').stat().st_size // 1024} KB")


if __name__ == '__main__':
    main()
