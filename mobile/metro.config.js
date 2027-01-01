const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.watchFolders.push(path.resolve(__dirname, "../web/public/data"));
config.watchFolders.push(path.resolve(__dirname, "../web/src/energy"));
config.watchFolders.push(path.resolve(__dirname, "../web/src/workouts"));
config.resolver.assetExts.push("tsv");
config.transformer.assetRegistryPath = require.resolve("react-native/asset-registry");

module.exports = config;
