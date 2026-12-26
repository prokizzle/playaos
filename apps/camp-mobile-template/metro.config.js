// Expo's default Metro config already understands the pnpm monorepo layout.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
