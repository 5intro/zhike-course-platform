"""检查文档引用、需求覆盖及结构；不执行应用或测试服务器。"""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parent.parent
files = list(root.rglob('*.md'))
errors = []
reqs = []
for path in files:
    content = path.read_text(encoding='utf-8')
    if '\ufffd' in content:
        errors.append(f'{path.name}: replacement character')
    if content.count('```') % 2:
        errors.append(f'{path.name}: unclosed code fence')
    for target in re.findall(r'\]\(<(.*?)>\)', content):
        if target.startswith(('http:', 'https:')):
            continue
        if not (path.parent / target).exists():
            errors.append(f'{path.name}: missing link {target}')
    expected = None
    in_code = False
    for number, line in enumerate(content.splitlines(), 1):
        if line.startswith('```'):
            in_code = not in_code
            expected = None
            continue
        if in_code:
            continue
        if line.startswith('|'):
            columns = len(re.split(r'(?<!\\)\|', line)) - 2
            if expected is None:
                expected = columns
            elif columns != expected:
                errors.append(f'{path.name}:{number}: inconsistent table columns')
        else:
            expected = None
    if path.parent.name == '模块需求':
        reqs += re.findall(r'^\| ((?:U|C|CL|HW|AI|QB|EX|KG|LAB)-\d{2}) \|', content, re.M)
    for forbidden in ['MySQL', 'qwen-plus', '百炼', '48学时', '评分结构及应对策略']:
        if forbidden in content:
            errors.append(f'{path.name}: obsolete text {forbidden}')
    if path.name != '00_项目总规划与阶段计划.md':
        if re.search(r'Vue|Pinia|Element Plus', content):
            errors.append(f'{path.name}: obsolete frontend outside comparison')

cases = json.loads((root / '维护' / '测试用例数据.json').read_text(encoding='utf-8'))
ids = [c['id'] for c in cases]
covered = {r for c in cases for r in c['requirements'] if not r.startswith('G-')}
if len(reqs) != 38 or len(set(reqs)) != 38:
    errors.append('Expected 38 unique baseline requirements')
if covered != set(reqs):
    errors.append(f'Requirement coverage mismatch: {set(reqs) ^ covered}')
if len(ids) != len(set(ids)):
    errors.append('Duplicate test IDs')
test_doc = (root / '05_详细测试用例.md').read_text(encoding='utf-8')
rendered_ids = re.findall(r'^### (TC-[A-Z0-9]+-\d{3}) ', test_doc, re.M)
if rendered_ids != ids:
    errors.append('Rendered test IDs differ from source')
for case in cases:
    if not all(case[k] for k in ['requirements', 'title', 'preconditions', 'steps', 'expected', 'evidence']):
        errors.append(f"Incomplete test: {case['id']}")
    if len(case['steps']) < 2:
        errors.append(f"Too few steps: {case['id']}")
main = (root / '00_项目总规划与阶段计划.md').read_text(encoding='utf-8')
hours = [int(x) for x in re.findall(r'^\| S\d .*?\| (\d+) \|', main, re.M)]
if sum(hours) != 544:
    errors.append(f'Work estimate inconsistent: {hours}')
print(f'Markdown documents: {len(files)}')
print(f'Baseline requirements: {len(reqs)}; planned test cases: {len(cases)}')
print(f'Baseline work: {sum(hours)} hours; with buffer: {sum(hours)*1.2:.1f} hours')
print(f'Errors: {len(errors)}')
for error in errors:
    print(error)
raise SystemExit(bool(errors))
