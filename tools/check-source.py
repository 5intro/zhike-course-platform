"""Small, dependency-free checks. This does not compile Java or execute SQL."""
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parent.parent
ET.parse(root / 'server/pom.xml')
for path in [root / 'web/package.json', root / 'web/tsconfig.json']:
    json.loads(path.read_text(encoding='utf-8'))
java = root / 'server/src/main/java'
files = list(java.rglob('*.java'))
graph = {}
for path in files:
    source = path.read_text(encoding='utf-8')
    package = re.search(r'package ([\w.]+);', source).group(1)
    assert str(path.relative_to(java).parent).replace('\\', '/').replace('/', '.') == package, path
    module = package.split('.')[2]
    graph.setdefault(module, set())
    for target in re.findall(r'import org\.courseplatform\.([\w.]+);', source):
        target_module = target.split('.')[0]
        if target_module != module:
            graph[module].add(target_module)
            if module not in {'bootstrap', 'platform'} and target_module not in {'platform'}:
                assert target.split('.')[1] == 'api', f'Cross-module private import: {path}: {target}'
    if module == 'platform':
        assert not graph[module], f'Platform depends on business: {path}'
    assert 'Runtime.getRuntime().exec' not in source and 'ProcessBuilder' not in source
def visit(module, stack):
    assert module not in stack, 'Package cycle: ' + ' -> '.join([*stack, module])
    for target in graph.get(module, []):
        visit(target, [*stack, module])
for module in graph:
    visit(module, [])
sql = (root / 'database/migrations/V1__identity_and_teaching.sql').read_text(encoding='utf-8')
tables = set(re.findall(r'CREATE TABLE (\w+)', sql))
assert set(re.findall(r'REFERENCES (\w+)', sql)) <= tables
assert len(tables) == 10
assert 'ON DELETE CASCADE' not in sql
print(f'Checked POM/JSON, {len(files)} Java package declarations, module dependencies and {len(tables)} migration table references.')
contract = json.loads((root / 'contracts/openapi.json').read_text(encoding='utf-8'))
documented = {(method.upper(), '/api/v1' + path) for path, operations in contract['paths'].items() for method in operations}
implemented = {('POST', '/api/v1/auth/login'), ('POST', '/api/v1/auth/logout')}
for path in java.rglob('*Controller.java'):
    source = path.read_text(encoding='utf-8')
    prefix = re.search(r'@RequestMapping\("([^"]+)"\)', source).group(1)
    for method, suffix in re.findall(r'@(Get|Post|Patch|Put|Delete)Mapping(?:\((?:value\s*=\s*)?"([^"]*)"[^)]*\))?', source):
        implemented.add((method.upper(), prefix + suffix))
assert documented == implemented, f'Contract route difference: {documented ^ implemented}'
def refs(value):
    if isinstance(value, dict):
        if '$ref' in value:
            current = contract
            for part in value['$ref'][2:].split('/'):
                current = current[part]
        for child in value.values():
            refs(child)
    elif isinstance(value, list):
        for child in value:
            refs(child)
refs(contract)
print(f'Checked {len(documented)} OpenAPI operations against controller/filter routes and resolved all schema references.')
print('No Java compilation, PostgreSQL execution, integration tests, or Docker operations performed.')
