import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parserPath = process.argv[2];
if (!parserPath) throw new Error('Pass an existing Babel bundle path; this script never installs dependencies.');
const { babelParse, traverse } = require(path.resolve(parserPath));
const root = path.resolve('web/src');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const files = walk(root).filter(file => /\.(ts|tsx|mjs)$/.test(file));
files.push(path.resolve('web/vite.config.ts'));
let imports = 0;
for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const ast = babelParse(text, file, true);
  // Parsing alone accepts <PageHeader/> even when its import is missing.
  traverse(ast, {
    JSXOpeningElement(element) {
      let rootName = element.node.name;
      while (rootName.type === 'JSXMemberExpression') rootName = rootName.object;
      if (rootName.type !== 'JSXIdentifier' || !/^[A-Z]/.test(rootName.name)) return;
      if (!element.scope.getBinding(rootName.name)) {
        throw new Error(`Unbound JSX component ${rootName.name} in ${file}:${rootName.loc?.start.line}`);
      }
    },
  });
  const sources = ast.program.body.flatMap(node => node.source?.value ? [node.source.value] : []);
  for (const match of text.matchAll(/import\(['"]([^'"]+)['"]\)/g)) sources.push(match[1]);
  for (const source of sources.filter(source => source.startsWith('.'))) {
    const resolved = path.resolve(path.dirname(file), source);
    if (![resolved, ...['.ts', '.tsx', '.mjs', '.css', '/index.ts'].map(ext => resolved + ext)].some(p => fs.existsSync(p))) throw new Error(`Missing import ${source} in ${file}`);
    imports++;
  }
}
console.log(`Parsed ${files.length} TypeScript/TSX/JS modules; ${imports} local imports resolve. No bundle, dependencies, or browser artifacts created.`);
