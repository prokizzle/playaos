/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

// biome-ignore lint/style/noCommonJs: Next.js webpack requires CJS for postcss config
module.exports = config;
