const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  fs: path.resolve(__dirname, 'components/tactical/assets/nodeCoreShim.js'),
  path: path.resolve(__dirname, 'components/tactical/assets/nodeCoreShim.js'),
};

module.exports = config;
