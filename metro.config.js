// metro.config.js
// Metro bundler config wired for NativeWind so Tailwind classes work on web + native.
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const { FileStore } = require("metro-cache");
const { metroCacheStores } = require("./scripts/lib/metro-cache.cjs");

const config = getDefaultConfig(__dirname);

config.resolver = {
  ...config.resolver,
  blockList: [
    ...(Array.isArray(config.resolver?.blockList)
      ? config.resolver.blockList
      : config.resolver?.blockList
        ? [config.resolver.blockList]
        : []),
    /\/__tests__\/.*/,
    /\.(test|spec)\.(ts|tsx)$/,
  ],
};

// Persist the transform cache between Vercel builds (scripts/lib/metro-cache.cjs).
const cacheStores = metroCacheStores(process.env, __dirname, FileStore);
if (cacheStores) config.cacheStores = cacheStores;

config.server = {
  ...config.server,
  unstable_serverExternalModules: [
    ...(config.server?.unstable_serverExternalModules ?? []),
  ],
};

module.exports = withNativeWind(config, {
  input: "./global.css",
  inlineRem: 16,
});
