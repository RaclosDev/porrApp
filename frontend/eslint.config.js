import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'coverage', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Accesibilidad: alt en imágenes, roles válidos, foco y manejo por teclado.
  {
    files: ['src/**/*.{jsx,tsx}'],
    ...jsxA11y.flatConfigs.recommended,
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // El foco inicial en diálogos y en la edición en línea es intencional (WAI-ARIA lo recomienda).
      'jsx-a11y/no-autofocus': 'off',
      // Los interruptores llevan el texto dentro de <span><strong>, a un nivel más de lo habitual.
      // SelectMenu es el desplegable propio: su botón es el control de la etiqueta que lo envuelve.
      'jsx-a11y/label-has-associated-control': [
        'error',
        { depth: 3, controlComponents: ['SelectMenu', 'DecimalInput'] },
      ],
      // Las regiones con scroll necesitan foco para desplazarse con el teclado.
      'jsx-a11y/no-noninteractive-tabindex': ['error', { roles: ['tabpanel', 'region'] }],
    },
  },
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx}'],
    plugins: {
      react,
      'react-hooks': reactHooks,
    },
    languageOptions: {
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Reglas pensadas para React Compiler, que este proyecto no usa.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react/jsx-uses-react': 'error',
      'react/jsx-uses-vars': 'error',
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true },
      ],
    },
    settings: {
      react: { version: 'detect' },
    },
  },
);
