#!/usr/bin/env python3
"""Keeps the top bar the same on every page. Edit LINKS / MENU here, then run:  python3 tools/sync-nav.py
Pages with the standard bar (<nav class="nav"> or the Discord page's <nav class="topnav">) get these links,
with aria-current on the section the page belongs to. Rend-Conomy is a menu: it opens on hover or focus, and
on phones its links show as a row under the bar on Rend-Conomy pages. The old sub-nav rows are removed.
Use --check to only report pages that are out of sync."""
import re, subprocess, sys

LINKS = [('/activity/', 'Play'), ('/rend-conomy/', 'Rend-Conomy'), ('/varandia/', 'Varandia'), ('/games/', 'Games'),
         ('/music/', 'Music'), ('/wiki/', 'Wiki'), ('/patch-notes/', 'Updates')]
# what's under the Rend-Conomy menu (and which pages count as Rend-Conomy)
MENU = [('/rend-conomy/', 'Market'), ('/rend-conomy/exchange/', 'Exchange'), ('/rend-conomy/map/', 'City map'),
        ('/museum/', 'Museum'), ('/bot/', 'The bot'), ('/profile/', 'Players')]
ALSO = {'/rend-conomy/': ['/museum/', '/bot/', '/profile/', '/birthday/'], '/games/': ['/face/']}

def url_of(path):
    return '/' + re.sub(r'index\.html$', '', path)

def section(path):
    """Which link is "this page": the longest link (or extra prefix) the page's URL starts with."""
    url, best, size = url_of(path), None, 0
    for href, _ in LINKS:
        for pre in [href] + ALSO.get(href, []):
            if url.startswith(pre) and len(pre) > size:
                best, size = href, len(pre)
    return best

def render(path, indent):
    cur, url = section(path), url_of(path)
    items = []
    for href, label in LINKS:
        attr = (' aria-current="page"' if url == href else ' aria-current="true"') if href == cur else ''
        if href == '/rend-conomy/':
            sub = ''.join(f'<a href="{h}"{" aria-current=\"page\"" if url == h or (h != "/rend-conomy/" and url.startswith(h)) else ""}>{l}</a>' for h, l in MENU)
            items.append(f'{indent}  <li class="menu{" here" if cur == href else ""}"><a href="{href}"{attr} aria-haspopup="true">{label}</a><div class="menu-list" role="menu">{sub}</div></li>')
        else:
            items.append(f'{indent}  <li><a href="{href}"{attr}>{label}</a></li>')
    out = f'{indent}<ul>\n' + '\n'.join(items) + f'\n{indent}</ul>'
    if cur == '/rend-conomy/':   # phones: the section's links as a row under the bar
        row = ''.join(f'<a href="{h}"{" aria-current=\"page\"" if url == h or (h != "/rend-conomy/" and url.startswith(h)) else ""}>{l}</a>' for h, l in MENU)
        out += f'\n{indent}<div class="navrow" aria-label="Rend-Conomy">{row}</div>'
    return out

check = '--check' in sys.argv
bad = []
files = subprocess.run(['git', 'ls-files', '*.html'], capture_output=True, text=True).stdout.split()
for f in files:
    if f.startswith('engine/') or f.startswith('backstage/'):
        continue
    s = open(f, encoding='utf-8').read()
    m = re.search(r'(<nav class="(?:nav|topnav)" aria-label="Main">\s*<a class="brand"[^>]*>[^<]*</a>\s*)(\s*)(<ul>.*?</ul>(?:\s*<div class="navrow"[^>]*>.*?</div>)?)', s, re.S)
    if not m:
        continue
    indent = re.search(r'\n([ \t]*)<ul>', m.group(0)).group(1)
    new = s[:m.start(3)] + render(f, indent).lstrip() + s[m.end(3):]
    new = re.sub(r'\n[ \t]*<nav class="subnav" aria-label="Rend-Conomy">.*?</nav>', '', new, flags=re.S)
    if new == s:
        continue
    bad.append(f)
    if not check:
        open(f, 'w', encoding='utf-8').write(new)
print(('Out of sync: ' if check else 'Updated: ') + (', '.join(bad) if bad else 'nothing'))
sys.exit(1 if check and bad else 0)
