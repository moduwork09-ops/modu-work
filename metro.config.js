const { createHash } = require('node:crypto');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Metro inlines Expo public variables into individual modules. Keep transforms
// from a different Supabase project or key out of this bundle.
const backendFingerprint = createHash('sha256')
  .update(JSON.stringify([
    process.env.EXPO_PUBLIC_SUPABASE_URL ?? null,
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? null,
  ]))
  .digest('hex');

config.cacheVersion = `${config.cacheVersion ?? ''}:${backendFingerprint}`;
module.exports = config;
