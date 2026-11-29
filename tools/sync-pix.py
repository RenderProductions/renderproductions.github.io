# Rebuilds the PIX map in rv.js from bot/emojis/pix.json, so the site and the bot swap the same emojis for the
# same art. Run after editing pix.json: python3 tools/sync-pix.py  (a test fails if they drift).
import json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
pix = json.load(open(os.path.join(ROOT, 'bot', 'emojis', 'pix.json'), encoding='utf8'))
items = [f"'{k}': '{v}'" for k, v in pix.items()]
lines, cur = [], ''
for it in items:
    if len(cur) + len(it) > 150: lines.append(cur.rstrip(' ')); cur = ''
    cur += it + ', '
lines.append(cur.rstrip(', '))
body = '  var PIX = {   // built from bot/emojis/pix.json by tools/sync-pix.py: edit that, not this\n' + ',\n'.join('    ' + l.rstrip(',') for l in lines) + '\n  };'
p = os.path.join(ROOT, 'rv.js'); s = open(p, encoding='utf8').read()
s2 = re.sub(r"  var PIX = \{.*?\n  \};", lambda m: body, s, count=1, flags=re.S)
open(p, 'w', encoding='utf8').write(s2)
print('rv.js PIX:', len(pix), 'entries', '(changed)' if s2 != s else '(already in sync)')
