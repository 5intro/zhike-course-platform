import assert from 'node:assert/strict';
import { register } from 'node:module';
import { ApiError, api } from '../../../shared/http/client.ts';

// Run the application's route, workspace and access hook with in-memory UI and query adapters.
export async function loadAuthRoute() {
  let fixture;
  const element = (type, props, ...children) => ({ type, key: props?.key, props: { ...props, children } });
  const Fragment = Symbol('Fragment');
  const Outlet = Symbol('Outlet');
  const Suspense = Symbol('Suspense');
  const matchPath = (pattern, pathname) => {
    const expected = pattern.replace(/\/$/, '').split('/');
    const actual = pathname.replace(/\/$/, '').split('/');
    if (actual.length !== expected.length) return null;
    const params = {};
    for (const [index, part] of expected.entries()) {
      if (part.startsWith(':') && actual[index]) params[part.slice(1)] = decodeURIComponent(actual[index]);
      else if (part !== actual[index]) return null;
    }
    return { params };
  };
  const deps = {
    react: {
      createElement: element, Fragment, Suspense, lazy: load => ({ load }),
      useState: init => fixture.state(init),
      useRef: init => fixture.state(() => ({ current: init }))[0],
      useId: () => fixture.state(() => String(++fixture.id))[0],
      useLayoutEffect: (run, inputs) => fixture.effect(run, inputs),
    },
    'react-router-dom': {
      Outlet, Link: 'Link', Navigate: 'Navigate', matchPath,
      useLocation: () => ({ pathname: fixture.pathname }),
      useParams: () => fixture.params,
      createBrowserRouter: routes => routes,
    },
    '@tanstack/react-query': { useQuery: options => fixture.queries.observe(options), useQueryClient: () => fixture.queries.cache },
    '/shared/auth/AuthProvider': { useAuth: () => fixture.queries.auth },
    '/shared/ui/Feedback': { Failure: 'Failure', Loading: 'Loading' },
    '/components/KnowledgeContent': { KnowledgeContent: 'KnowledgeContent', AccessRecheck: 'AccessRecheck' },
    '/components/KnowledgeEditor': { KnowledgeEditor: 'KnowledgeEditor' },
    '/app/Shell': { default: () => element(Fragment, null, element('ShellContent'), element(Outlet)) },
    '/knowledge.css': {},
    '/question-entry.css': {},
  };
  const mocks = Object.fromEntries(Object.entries(deps).map(([name, bindings]) => [name, Object.keys(bindings)]));
  register('./authRouteLoader.mjs', import.meta.url, { data: mocks });
  globalThis.__knowledgeAuthRouteHarness = deps;
  let guard, shell, graphRoute;
  try {
    const { router } = await import('../../../app/router.tsx');
    guard = router.find(route => route.children);
    [shell] = guard.children;
    graphRoute = shell.children.find(route => matchPath(route.path ?? '', '/courses/7/knowledge-graph'));
    const lazy = graphRoute.element.props.children[0].type;
    lazy.component = (await lazy.load()).default;
  } finally {
    delete globalThis.__knowledgeAuthRouteHarness;
  }
  return pathname => {
    fixture?.dispose();
    fixture = mountRoute(guard, shell, graphRoute, pathname, { element, Fragment, Outlet, Suspense, matchPath });
    return fixture;
  };
}

function createQueryAdapter() {
  const reads = new Map();
  let meRead;
  const key = queryKey => JSON.stringify(queryKey);
  const auth = { user: null, error: null, loading: true };
  const cache = {
    getQueryState: queryKey => queryKey[0] === 'me'
      ? { data: auth.user, status: auth.loading ? 'pending' : auth.error ? 'error' : 'success' }
      : reads.get(key(queryKey)),
    cancelQueries: ({ queryKey }) => reads.get(key(queryKey))?.controller?.abort(),
    invalidateQueries: ({ queryKey }) => reads.get(key(queryKey))?.refetch(),
    refetchQueries: ({ queryKey, exact }) => {
      assert.deepEqual(queryKey, ['me']);
      assert.equal(exact, true);
      meRead = readIdentity();
      return meRead;
    },
  };

  async function readIdentity() {
    try {
      auth.user = await api('/me');
      auth.error = null;
    } catch (error) {
      auth.error = error instanceof ApiError && error.status === 401 ? null : error;
      if (!auth.error) auth.user = null;
    } finally {
      auth.loading = false;
    }
  }

  const queries = {
    auth, cache, online: true,
    observe({ queryKey, queryFn, enabled }) {
      const id = key(queryKey);
      if (!reads.has(id)) reads.set(id, { status: 'pending', fetchStatus: 'idle', error: null });
      const state = reads.get(id);
      state.refetch = () => {
        if (!queries.online) {
          state.fetchStatus = 'paused';
          return;
        }
        if (state.task) return state.task;
        const controller = new AbortController();
        state.controller = controller;
        state.fetchStatus = 'fetching';
        state.task = queryFn({ signal: controller.signal }).then(data => {
          if (!controller.signal.aborted) Object.assign(state, { data, status: 'success', error: null });
        }, error => {
          if (!controller.signal.aborted) Object.assign(state, { status: 'error', error });
        }).finally(() => {
          state.fetchStatus = 'idle';
          state.task = undefined;
        });
        return state.task;
      };
      if (enabled && state.status === 'pending' && !state.task) state.refetch();
      return state;
    },
    refetchIdentity: () => cache.refetchQueries({ queryKey: ['me'], exact: true }),
    identitySettled: () => meRead,
    graphsSettled: () => Promise.all([...reads.values()].map(read => read.task)),
  };
  return queries;
}

function mountRoute(guard, shell, graphRoute, initialPath, runtime) {
  const { element, Fragment, Outlet, Suspense, matchPath } = runtime;
  const mounted = new Map();
  let active, slot, changed, effects;
  const fixture = {
    queries: createQueryAdapter(), id: 0, pathname: initialPath,
    get params() { return matchPath(graphRoute.path, fixture.pathname)?.params ?? {}; },
    state(init) {
      const hooks = active.hooks;
      const index = slot++;
      if (!(index in hooks)) hooks[index] = typeof init === 'function' ? init() : init;
      return [hooks[index], action => {
        const next = typeof action === 'function' ? action(hooks[index]) : action;
        changed ||= !Object.is(hooks[index], next);
        hooks[index] = next;
      }];
    },
    effect(run, inputs) {
      const hooks = active.hooks;
      const index = slot++;
      const previous = hooks[index];
      if (previous && inputs.every((value, i) => Object.is(value, previous.inputs[i]))) return;
      effects.push(() => {
        previous?.cleanup?.();
        hooks[index] = { inputs, cleanup: run() };
      });
    },
    dispose() {
      for (const instance of mounted.values()) dispose(instance);
      mounted.clear();
    },
    render() {
      let output;
      do {
        changed = false;
        effects = [];
        const seen = new Set();
        output = walk(guard.element, 'guard', 0, false, seen);
        for (const [address, instance] of mounted) {
          if (!seen.has(address)) {
            dispose(instance);
            mounted.delete(address);
          }
        }
        effects.forEach(run => run());
      } while (changed);
      return output;
    },
  };

  function dispose(instance) {
    for (const hook of instance.hooks) hook?.cleanup?.();
  }

  function walk(node, address, depth, hidden, seen) {
    if (!node || typeof node !== 'object') return [];
    const { type, props } = node;
    if (type === Outlet) {
      const outlet = depth === 0 ? shell.element
        : matchPath(graphRoute.path, fixture.pathname) ? graphRoute.element : element('OtherPage');
      return walk(outlet, address + '/outlet', depth + 1, hidden, seen);
    }
    if (typeof type === 'function' || type.component) {
      const component = type.component ?? type;
      const instance = mounted.get(address);
      if (instance && (instance.component !== component || instance.key !== node.key)) {
        dispose(instance);
        mounted.delete(address);
      }
      if (!mounted.has(address)) mounted.set(address, { hooks: [], component, key: node.key });
      seen.add(address);
      active = mounted.get(address);
      slot = 0;
      const output = component(props);
      return walk(output, address + '/component/' + (node.key ?? ''), depth, hidden, seen);
    }
    const children = props.children.flatMap((child, index) =>
      walk(child, address + '/' + index, depth, hidden || !!props.hidden, seen));
    return type === Fragment || type === Suspense ? children : [{ ...node, hidden }, ...children];
  }

  return fixture;
}
