import { strict as assert } from 'node:assert';
import { canPresentUpdate, checkUpdateNotice } from './updateNotice';
import { compareVersions, historyForVersion, releases } from './releases';

async function run() {
  const scheduleKey = 'modu-work.user.A.shift-settings.v1';
  const data = new Map([[scheduleKey, 'existing schedule'], ['sb-client-auth-token', 'existing session']]);
  let rejectWrite = false;
  const storage = {
    async getItem(key: string) { return data.get(key) ?? null; },
    async setItem(key: string, value: string) {
      if (rejectWrite) throw Error('disk full');
      data.set(key, value);
    },
  };
  const catalog = [...releases, { ...releases[0], version: '1.0.10' }];
  const open = (version: string, wasUpdated: boolean, installedAt = 101) =>
    checkUpdateNotice(storage, version, catalog, { installedAt, wasUpdated });

  const previousSize = data.size;
  const first = await open('1.0.1', true);
  assert.equal(first?.release.title, releases[0].title);
  assert.equal(data.size, previousSize, 'presentation does not acknowledge the notice');
  assert.ok(await open('1.0.1', true), 'killed before dismissal');
  rejectWrite = true;
  await assert.rejects(first!.acknowledge());
  rejectWrite = false;
  await first!.acknowledge();
  assert.equal(await open('1.0.1', true), null, 'same app relaunched or switched account');

  const next = await open('1.0.10', true);
  assert.equal(next?.release.version, '1.0.10');
  await next!.acknowledge();
  assert.equal(await open('1.0.1', true), null, 'downgrade cannot reset the acknowledged version');
  assert.equal(await open('1.0.10', true), null);
  assert.equal(await open('1.0.1', false, 202), null, 'fresh install ignores restored markers and unrelated app data');
  assert.equal(await open('1.0.1', true, 202), null, 'same marketing version rebuilt');
  assert.equal(await open('1.0.2', true, 202), null, 'a release without notes remains silent');
  assert.ok(await open('1.0.10', true, 202));
  assert.equal(data.get(scheduleKey), 'existing schedule');
  assert.equal(data.get('sb-client-auth-token'), 'existing session');
  assert.equal(data.size, previousSize + 1);

  assert.equal(historyForVersion('1.0.0').length, 0);
  assert.equal(historyForVersion('1.0.1')[0], releases[0]);
  assert.ok(compareVersions('1.0.10', '1.0.2') > 0);
  for (const route of [['auth'], ['(tabs)'], ['(tabs)', 'index']]) {
    assert.ok(canPresentUpdate(route, true, true));
    assert.equal(canPresentUpdate(route, false, true), false, 'permission dialog takes priority');
    assert.equal(canPresentUpdate(route, true, false), false, 'unfinished setup');
  }
  for (const route of [[], ['index'], ['onboarding', 'index'], ['tutorial'], ['reset-password'], ['update-history'], ['(tabs)', 'calendar'], ['(tabs)', 'my']]) {
    assert.equal(canPresentUpdate(route, true, true), false, route.join('/'));
  }
  console.log('PASS update lifecycle, replay catalog, storage isolation, prompt arbitration');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
