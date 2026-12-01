// Minimal lint: catches the crash class that shipped in iOS 1.5.5 (a hook called after an
// early return -> "Rendered more hooks than during the previous render" -> Hermes crash).
// Covers web (src), mobile (mobile/app, mobile/src) and shared packages. `npm run lint`.
import hooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: [
      '**/node_modules/**', '**/dist/**', '**/build/**', '**/.expo/**', '**/.vercel/**',
      'mobile/ios/**', 'mobile/android/**', 'graphify-out/**', 'apps/admin/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
];
