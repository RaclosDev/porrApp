export default {
  'frontend/**/*.{ts,tsx}': [
    'prettier --write --ignore-path frontend/.prettierignore',
    'node scripts/lint-staged-frontend.mjs',
  ],
  'frontend/**/*.{json,css,md}': ['prettier --write --ignore-path frontend/.prettierignore'],
};
