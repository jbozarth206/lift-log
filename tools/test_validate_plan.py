#!/usr/bin/env python3
"""Schema checks for the optional exercise demo field. Does not touch plan.json."""
import json, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VALID = ROOT / 'tools' / 'validate_plan.py'
base = json.loads((ROOT / 'plan.json').read_text())


def run(plan):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump(plan, f)
        name = f.name
    out = subprocess.run([sys.executable, str(VALID), name, '--no-prev'], capture_output=True, text=True)
    return out.returncode, out.stdout + out.stderr


def first_exercise(plan):
    for groups in plan['phases'].values():
        for focuses in groups.values():
            for items in focuses.values():
                if items:
                    return items[0]
    raise SystemExit('no exercise')


ok, text = run(base)
if ok != 0:
    print(text)
    raise SystemExit('current plan.json should pass with --no-prev')

for demo in ('incline-db-press', 'assets/demos/custom.webp', 'https://cdn.example.com/a.gif'):
    p = json.loads(json.dumps(base))
    first_exercise(p)['demo'] = demo
    code, text = run(p)
    if code != 0:
        print(text)
        raise SystemExit(f'demo {demo!r} should be valid')

for demo in ('javascript:alert(1)', 'http://example.com/a.gif', '../secret.webp', 'https://bad host/a.gif', ''):
    p = json.loads(json.dumps(base))
    first_exercise(p)['demo'] = demo
    code, text = run(p)
    if code == 0:
        raise SystemExit(f'demo {demo!r} should be rejected')

p = json.loads(json.dumps(base))
first_exercise(p)['notes'] = 'Started testosterone last week'
code, text = run(p)
if code == 0 or 'PRIVACY' not in text:
    print(text)
    raise SystemExit('PRIVACY check regressed')


def fail(msg, text):
    print(text)
    raise SystemExit(msg)


fixture = ROOT / 'tools' / 'fixtures' / 'superset-plan.json'
code, text = run(json.loads(fixture.read_text()))
if code != 0:
    fail('superset sample fixture should pass', text)
if 'unknown key "superset"' in text:
    fail('superset should be a known field', text)
if 'superset "A"' not in text and 'supersets:' not in text:
    fail('validator should report superset groups', text)

# Today's shape: a pair split across back and chest, plus a same-list pair, on the live plan.
p = json.loads(json.dumps(base))
p['phases']['recomp']['back']['upper'][0]['superset'] = 'A'
p['phases']['recomp']['chest']['upper'][0]['superset'] = 'A'
p['phases']['recomp']['back']['upper'][1]['superset'] = 'B'
p['phases']['recomp']['back']['upper'][2]['superset'] = 'B'
code, text = run(p)
if code != 0:
    fail('cross-block superset on the current plan should pass', text)

p = json.loads(json.dumps(base))
p['phases']['recomp']['back']['upper'][0]['superset'] = ' A '
code, text = run(p)
if code == 0 or 'only one member' not in text:
    fail('a trimmed key with one member should fail', text)

p = json.loads(json.dumps(base))
p['phases']['recomp']['back']['upper'][0]['superset'] = 'A'
p['phases']['recomp']['back']['upper'][1]['superset'] = 'B'
code, text = run(p)
if code == 0 or text.count('only one member') < 2:
    fail('two singleton groups should both fail', text)

for bad in (1, '', 'A B', '1A', None, ['Lat Pulldown'], '../x'):
    p = json.loads(json.dumps(base))
    p['phases']['recomp']['back']['upper'][0]['superset'] = bad
    p['phases']['recomp']['back']['upper'][1]['superset'] = bad
    code, text = run(p)
    if code == 0:
        fail(f'superset {bad!r} should be rejected', text)

p = json.loads(json.dumps(base))
p['phases']['recomp']['back']['upper'][0]['superset'] = 'A'
p['phases']['recomp']['back']['mid'][0]['superset'] = 'B'
code, text = run(p)
if code == 0 or 'conflicts' not in text:
    fail('one exercise in two groups should fail', text)

p = json.loads(json.dumps(base))
arm = p['phases']['recomp']['arms']['all']
for i in range(4):
    arm[i]['superset'] = 'Q'
code, text = run(p)
if code == 0 or 'tri-set' not in text:
    fail('a 4-member group should fail', text)

p = json.loads(json.dumps(base))
rx = p['prescriptions']
# ids from the published plan: pulldown + incline DB, this phase only
rx['mwcf199pucr7t']['superset'] = 'A'
rx['mwcf199pucr7t']['phase'] = 'recomp'
rx['mwcf199p1iw2a']['superset'] = 'A'
rx['mwcf199p1iw2a']['phase'] = 'recomp'
code, text = run(p)
if code != 0:
    fail('prescription superset pair in one phase should pass', text)

p = json.loads(json.dumps(base))
rx = p['prescriptions']
rx['mwcf199pucr7t']['superset'] = 'A'
rx['mwcf199p1iw2a']['superset'] = 'A'
code, text = run(p)
if code == 0 or 'unknown' not in text.lower():
    fail('a prescription superset with no phase should not leak into phases that lack that id', text)

p = json.loads(json.dumps(base))
p['prescriptions']['not-a-real-exercise'] = {
    'sets': [{'weight': 10, 'reps': 8}], 'superset': 'Z', 'phase': 'recomp', 'updated': '2026-12-06'}
code, text = run(p)
if code == 0 or 'not-a-real-exercise' not in text:
    fail('unknown superset reference should fail', text)

p = json.loads(json.dumps(base))
p['phases']['recomp']['back']['upper'][0]['superset'] = 'A'
p['prescriptions']['mwcf199pucr7t']['superset'] = 'B'
p['prescriptions']['mwcf199pucr7t']['phase'] = 'recomp'
code, text = run(p)
if code == 0 or 'conflicts' not in text:
    fail('list item and prescription keys must agree', text)

print('OK validate demo field and supersets')
