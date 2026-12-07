const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require(name) {
    assert(Object.hasOwn(imports, name), 'unexpected dependency: ' + name);
    return imports[name];
  } });
  return exports;
}

const scoped = load('../storage/userScopedStorageKey.ts');
const lifecycle = load('togetherPushLifecycle.ts');
const tokenKey = owner => scoped.getUserScopedStorageKey(owner, 'modu-work.together-push-token.v1');

function fixture(flag) {
  const calls = [];
  const autoRegistration = [];
  const values = new Map();
  let removeFails = false;
  let rpcFails = false;
  const owner = 'qa-owner';
  let session = { user: { id: owner } };
  const storage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async key => { if (removeFails) throw Error('disk'); values.delete(key); },
  };
  const supabase = { auth: {
    getSession: async () => ({ data: { session } }),
    signOut: async () => { calls.push('signOut'); session = null; return { error: null }; },
  }, rpc: async name => { calls.push(name); return { error: rpcFails ? Error('unavailable') : null }; },
  functions: { invoke: async name => { calls.push(name); return { error: null }; } } };
  const client = load('togetherPushClient.ts', {
    '@react-native-async-storage/async-storage': storage,
    'expo-constants': { expoConfig: { extra: { togetherPushEnabled: flag, eas: { projectId: 'fixture' } } } },
    'expo-notifications': {
      setAutoServerRegistrationEnabledAsync: async enabled => { autoRegistration.push(enabled); },
      getPermissionsAsync: async () => { calls.push('permission'); return { granted: true }; },
      getExpoPushTokenAsync: async () => { calls.push('getToken'); return { data: 'fixture-token' }; },
    },
    'react-native': { Platform: { OS: 'android' } }, '../../lib/supabase': { supabase },
    '../storage/userScopedStorageKey': scoped, './togetherPushLifecycle': lifecycle,
    './notificationRuntime': { ensureNotificationChannel: async () => { calls.push('channel'); } },
    './notificationSettings': { createNotificationSettingsStore: () => ({
      load: async () => { calls.push('settings'); return { enabled: true }; },
    }) },
  });

  // Exercise the sign-out method consumed by the account screen with its signed-in state.
  const hooks = {
    createContext: () => ({ Provider: 'provider' }), useState: initial => [initial === null ? session : initial, () => {}],
    useMemo: callback => callback(), useRef: current => ({ current }), useEffect: () => {},
  };
  const auth = load('../auth/AuthContext.tsx', {
    react: hooks, 'react/jsx-runtime': { jsx: (_, props) => props },
    '@react-native-async-storage/async-storage': storage, './accountDeletion': { createAccountDeletionController: () => ({}) },
    './deletedAccountCleanup': {}, '../../lib/supabase': { supabase },
    '../notifications/togetherPushClient': client,
    '../notifications/notificationRuntime': { setNotificationOwner: async id => { calls.push(id === null ? 'clearLocalOwner' : 'setLocalOwner'); } },
  });
  return { owner, client, values, calls, autoRegistration, signOut: () => auth.AuthProvider({ children: null }).value.signOut(),
    setRemoveFailure(value) { removeFails = value; }, setRpcFailure(value) { rpcFails = value; } };
}

test('disabled remote Push skips settings, Expo, RPC and dispatch; v5 orphan cache permits logout', async () => {
  for (const flag of [false, undefined, 'true']) {
    const h = fixture(flag);
    h.setRpcFailure(true);
    h.values.set(tokenKey(h.owner), JSON.stringify(['old-unregistered']));
    h.values.set(tokenKey('other'), 'other-cache');
    h.values.set('local-notification-settings', 'keep');
    await h.client.refreshTogetherPushRegistration(h.owner);
    await h.client.refreshTogetherPushRegistration(h.owner, false);
    await h.client.dispatchPendingTogetherPush();
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.autoRegistration, [false]);
    const result = await h.signOut();
    assert.equal(result.error, null);
    assert.deepEqual(h.calls, ['clearLocalOwner', 'signOut']);
    assert.equal(h.values.has(tokenKey(h.owner)), false);
    assert.equal(h.values.get(tokenKey('other')), 'other-cache');
    assert.equal(h.values.get('local-notification-settings'), 'keep');
  }
});

test('a local cache removal failure cannot strand the signed-in user when Push is undeployed', async () => {
  const h = fixture(false);
  h.values.set(tokenKey(h.owner), 'orphan');
  h.setRpcFailure(true);
  h.setRemoveFailure(true);
  assert.equal((await h.signOut()).error, null);
  assert.deepEqual(h.calls, ['clearLocalOwner', 'signOut']);
  assert.equal(h.values.get(tokenKey(h.owner)), 'orphan');
});

test('enabled remote Push requires server unregister before logout and supports retry', async () => {
  const h = fixture(true);
  await h.client.refreshTogetherPushRegistration(h.owner);
  await h.client.dispatchPendingTogetherPush();
  assert.deepEqual(h.autoRegistration, []);
  assert.deepEqual(h.calls, ['settings', 'channel', 'permission', 'getToken',
    'register_my_push_token', 'together-shared-event-push']);
  h.calls.length = 0;
  h.setRpcFailure(true);
  assert((await h.signOut()).error);
  assert.deepEqual(h.calls, ['unregister_my_push_token']);
  assert(h.values.has(tokenKey(h.owner)));
  h.setRpcFailure(false);
  assert.equal((await h.signOut()).error, null);
  assert.deepEqual(h.calls, ['unregister_my_push_token', 'unregister_my_push_token', 'clearLocalOwner', 'signOut']);
  assert.equal(h.values.has(tokenKey(h.owner)), false);
});
