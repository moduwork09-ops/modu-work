'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');

// Versions 3–5 use this public key. Once retired, a build containing it loses API access.
const legacyKeyFingerprint = 'd153f0558cc5cc6ea56e8dd1652746296354c58389c923d83802ee222d540303';

function validateProductionPublishableKey(key) {
  if (typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('A Supabase publishable key is required for the production Android build');
  }
  if (createHash('sha256').update(key).digest('hex') === legacyKeyFingerprint) {
    throw new Error('The production Android build still uses the version 3–5 Supabase key');
  }
}

function syncVersionCodeInGradle(source, versionCode) {
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    throw new Error('Invalid Android versionCode in app.json');
  }
  const pattern = /^([ \t]*versionCode[ \t]+)\d+([ \t]*)$/gm;
  if ([...source.matchAll(pattern)].length !== 1) {
    throw new Error('Expected exactly one Android versionCode in app/build.gradle');
  }
  return source.replace(pattern, (_, prefix, suffix) => `${prefix}${versionCode}${suffix}`);
}

if (require.main === module && process.env.EAS_BUILD_PLATFORM === 'android'
  && process.env.EAS_BUILD_PROFILE === 'production') {
  const root = path.join(__dirname, '..');
  const appConfig = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  validateProductionPublishableKey(process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
  const source = fs.readFileSync(gradlePath, 'utf8');
  const updated = syncVersionCodeInGradle(source, appConfig.expo?.android?.versionCode);
  if (updated !== source) fs.writeFileSync(gradlePath, updated);
}

module.exports = { syncVersionCodeInGradle, validateProductionPublishableKey };
