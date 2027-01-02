import { readFile } from 'node:fs/promises';

const browserSources = new Set(['app/router.tsx', 'modules/knowledge/pages/KnowledgePage.tsx']
  .map(path => new URL('../../../' + path, import.meta.url).href));
const accessHook = new URL('../useKnowledgeAccess.ts', import.meta.url).href;
const scheme = 'kg-route-test:';
let mocks;

export function initialize(data) {
  mocks = data;
}

export function resolve(specifier, context, next) {
  if (!browserSources.has(context.parentURL) && context.parentURL !== accessHook) return next(specifier, context);
  const url = specifier.startsWith('.') ? new URL(specifier, context.parentURL) : undefined;
  const mock = url ? Object.keys(mocks).find(name => name.startsWith('/') && url.pathname.endsWith(name)) : specifier;
  if (Object.hasOwn(mocks, mock)) return { url: scheme + mock, shortCircuit: true };
  if (url && !/\.[a-z]+$/i.test(url.pathname)) {
    const tsx = url.href + '.tsx';
    return next(browserSources.has(tsx) ? tsx : url.href + '.ts', context);
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith(scheme)) {
    const name = url.slice(scheme.length);
    const setup = 'const deps = globalThis.__knowledgeAuthRouteHarness[' + JSON.stringify(name) + '];';
    const exports = mocks[name].map(binding => binding === 'default'
      ? 'export default deps.default;' : 'export const ' + binding + ' = deps.' + binding + ';');
    return { format: 'module', source: [setup, ...exports].join('\n'), shortCircuit: true };
  }
  if (browserSources.has(url)) {
    return { format: 'module-typescript', source: await readFile(new URL(url)), shortCircuit: true };
  }
  return next(url, context);
}
