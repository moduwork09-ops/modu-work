const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const supabase = require('@supabase/supabase-js');

function load(file, resolve, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const { outputText } = ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX,
  } });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: resolve, URL, ...globals });
  return exports;
}

const recovery = load('passwordRecovery.ts', require);
const code = 'a'.repeat(32);
const oldCode = 'b'.repeat(32);
const link = value => recovery.PASSWORD_RESET_REDIRECT + '?code=' + value;

function harness() {
  const values = new Map([['main-auth', 'unchanged']]);
  const issued = new Map();
  const requests = [];
  const exchanges = [];
  const sendFailures = [];
  const storage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => values.set(key, value),
    removeItem: async key => values.delete(key),
    multiRemove: async keys => keys.forEach(key => values.delete(key)),
  };
  const crypto = {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' },
    getRandomValues: buffer => webcrypto.getRandomValues(buffer),
    digestStringAsync: async (algorithm, text, options) => {
      assert.equal(algorithm, 'SHA-256');
      return createHash('sha256').update(text).digest(options.encoding);
    },
  };

  async function fetchFixture(input, options) {
    const url = new URL(input);
    assert.equal(url.origin, 'https://project.invalid');
    const body = JSON.parse(options.body || '{}');
    if (url.pathname === '/auth/v1/recover') {
      assert.equal(url.searchParams.get('redirect_to'), recovery.PASSWORD_RESET_REDIRECT);
      assert.equal(options.headers.apikey, 'fixture');
      assert.equal(body.code_challenge_method, 's256');
      assert.match(body.code_challenge, /^[\w-]{43}$/);
      requests.push(body.code_challenge);
      const failure = sendFailures.shift();
      if (failure === 'network') throw new Error('Connection lost');
      if (failure) return new Response(null, { status: failure });
      return Response.json({});
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
      exchanges.push(body.auth_code);
      const digest = createHash('sha256').update(body.code_verifier).digest('base64url');
      if (issued.get(body.auth_code) !== digest) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      issued.delete(body.auth_code);
      return Response.json({ access_token: 'fixture', refresh_token: 'fixture', expires_in: 3600,
        user: { id: 'fixture', email: 'qa@example.invalid' } });
    }
    if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
    throw new Error('Unexpected fixture request');
  }

  function start() {
    return load('passwordRecoveryClient.ts', name => {
      if (name === 'react-native-url-polyfill/auto') return {};
      if (name === 'expo-crypto') return crypto;
      if (name.endsWith('/async-storage')) return storage;
      if (name === './passwordRecovery') return recovery;
      if (name === '@supabase/supabase-js') return { ...supabase, createClient: (url, key, options) =>
        supabase.createClient(url, key, { ...options, global: { fetch: fetchFixture } }) };
      throw Error(name);
    }, { fetch: fetchFixture, process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://project.invalid',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'fixture' } } }).passwordRecovery;
  }
  return { values, issued, requests, exchanges, crypto, start, sendFailures };
}

test('native S256 recovery survives restart and stale mail while preserving the main session', async () => {
  const h = harness();
  const first = h.start();
  await first.request('qa@example.invalid');
  h.issued.set(oldCode, h.requests.at(-1));
  await first.request('qa@example.invalid');
  h.issued.set(code, h.requests.at(-1));
  assert.notEqual(h.requests[0], h.requests[1]);

  const restarted = h.start();
  assert.throws(() => restarted.accept(link(oldCode), code));
  assert.equal(h.exchanges.length, 0);
  await assert.rejects(restarted.accept(link(oldCode), oldCode));
  const result = restarted.accept(link(code), code);
  assert.equal(restarted.accept(link(code), code), result);
  assert.equal((await result).userId, 'fixture');
  assert.deepEqual(h.exchanges, [oldCode, code]);
  assert.equal(h.values.get('main-auth'), 'unchanged');
  assert(!h.values.has(recovery.PASSWORD_RECOVERY_STORAGE_KEY + '-pending-s256'));
  await assert.rejects(h.start().accept(link(code), code));
  assert.equal(h.exchanges.length, 2);
});

test('missing native crypto stops before sending mail', async () => {
  for (const method of ['getRandomValues', 'digestStringAsync']) {
    const h = harness();
    h.crypto[method] = () => { throw new Error('unavailable'); };
    await assert.rejects(h.start().request('qa@example.invalid'));
    assert.equal(h.requests.length, 0);
    assert.equal(h.values.size, 1);
  }
});

test('a denied or unacknowledged resend preserves the last confirmed proof', async () => {
  for (const failure of [429, 503, 'network']) {
    const h = harness();
    const flow = h.start();
    h.sendFailures.push(failure);
    const reason = failure === 429 ? /recovery_request_limited/ : /recovery_delivery_unconfirmed/;
    await assert.rejects(flow.request('qa@example.invalid'), reason);
    assert.equal(h.values.size, 1);

    await flow.request('qa@example.invalid');
    h.issued.set(code, h.requests.at(-1));
    h.sendFailures.push(failure);
    await assert.rejects(flow.request('qa@example.invalid'), reason);
    assert.equal((await h.start().accept(link(code), code)).userId, 'fixture');
    assert.deepEqual(h.exchanges, [code]);
    assert.equal(h.values.get('main-auth'), 'unchanged');
  }
});

test('cancel, locally expired proof, corrupt proof and v5-only verifier cannot authorize exchange', async () => {
  const key = recovery.PASSWORD_RECOVERY_STORAGE_KEY;
  for (const scenario of ['cancel', 'expired', 'corrupt', 'legacy']) {
    const h = harness();
    const flow = h.start();
    if (scenario === 'legacy') {
      h.values.set(key + '-code-verifier', JSON.stringify('fixture/recovery'));
    } else {
      await flow.request('qa@example.invalid');
      if (scenario === 'cancel') await flow.cancel();
      if (scenario === 'expired') {
        const pending = JSON.parse(h.values.get(key + '-pending-s256'));
        pending.createdAt = 1;
        h.values.set(key + '-pending-s256', JSON.stringify(pending));
      }
      if (scenario === 'corrupt') h.values.set(key + '-pending-s256', '{');
    }
    await assert.rejects(flow.accept(link(code), code));
    assert.equal(h.exchanges.length, 0);
    assert.equal(h.values.size, 1);
    assert.equal(h.values.get('main-auth'), 'unchanged');
  }
});

test('reset screen reads the native snapshot on mount and after a subscription race', async () => {
  for (const state of ['cold', 'warm-before-mount', 'warm-during-subscribe', 'wrong-route', 'server-error']) {
    const target = state === 'server-error' ? recovery.PASSWORD_RESET_REDIRECT + '?error_code=otp_expired' : link(code);
    let cached = state === 'warm-during-subscribe' ? null : target;
    let observed;
    let acceptCount = 0;
    let subscriber;
    let removed = false;
    let effects = [];
    let hook;
    const native = {
      getLinkingURL: () => cached,
      addEventListener: (_, listener) => { subscriber = listener; return { remove() { removed = true; } }; },
    };
    const activeCode = state === 'server-error' ? undefined : state === 'wrong-route' ? oldCode : code;
    const screenStates = [];
    const react = {
      useState: value => [value, next => { if (value === 'checking') screenStates.push(next); }],
      useRef: current => ({ current }),
      useEffect: effect => effects.push(effect),
      useSyncExternalStore: (subscribe, snapshot) => { hook = { subscribe, snapshot }; return snapshot(); },
    };
    const file = '../../../app/reset-password.tsx';
    const screen = load(file, name => {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null };
      if (name === 'expo-linking') return native;
      if (name === 'expo-router') return { useRouter: () => ({}), useLocalSearchParams: () => ({ code: activeCode }) };
      if (name.endsWith('/constants')) return { useAppTheme: () => ({}), spacing: {} };
      if (name.endsWith('/passwordRecoveryClient')) return { passwordRecovery: { accept: (url, routeCode) => {
        if (recovery.parseRecoveryCode(url) !== routeCode) throw Error('wrong_route');
        acceptCount++;
        return Promise.resolve({ email: 'qa@example.invalid' });
      } } };
      return {};
    }).default;
    function render() {
      effects = [];
      screen();
      for (const effect of effects) effect();
    }
    render();
    if (state === 'warm-during-subscribe') cached = link(code);
    // useSyncExternalStore rechecks getSnapshot after subscription and on every notification.
    const stop = hook.subscribe(() => { observed = hook.snapshot(); });
    observed = hook.snapshot();
    if (state === 'warm-during-subscribe') render();
    await new Promise(setImmediate);
    assert.equal(observed, target);
    const shouldReject = state === 'wrong-route' || state === 'server-error';
    assert.equal(acceptCount, shouldReject ? 0 : 1);
    assert.equal(screenStates.at(-1), shouldReject ? 'invalid' : 'ready');
    cached = null; subscriber();
    assert.equal(observed, null);
    stop();
    assert.equal(removed, true);
  }
});
