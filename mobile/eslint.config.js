const expoFlat = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier');

module.exports = [
  {
    ignores: ['node_modules/', 'dist/', '.expo/', 'web-build/', 'ios/', 'android/'],
  },
  ...expoFlat,
  prettierConfig,
  {
    plugins: {
      prettier: require('eslint-plugin-prettier'),
    },
    rules: {
      'prettier/prettier': 'warn',
    },
  },
];
