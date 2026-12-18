const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
// Expo's default worker count follows CPU count; a single worker avoids
// memory spikes during the large web bundle in the Replit workspace.
config.maxWorkers = 1;
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  fs: path.resolve(__dirname, 'components/tactical/assets/nodeCoreShim.js'),
  path: path.resolve(__dirname, 'components/tactical/assets/nodeCoreShim.js'),
};

module.exports = config;
