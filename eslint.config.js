import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'predictor/**/*', 'web/**/*', 'backend/**/*', 'api/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
