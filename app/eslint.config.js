// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Build scripts that Node runs itself.
    files: ['i18n/*.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    // Text and TextInput come from components/text, which applies the brand typeface by weight.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/text.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['Text', 'TextInput'],
              message: "Text ve TextInput'u '@/components/text' içinden al: marka yazı tipi orada kalınlığa göre uygulanır.",
            },
            {
              name: 'expo-router',
              importNames: ['router', 'useRouter'],
              message: "router'ı '@/lib/router' içinden al: gezinme hazır değilken (Android Activity'yi kapatıp açınca) çağrı beklesin, uygulama hata ekranına düşmesin.",
            },
          ],
        },
      ],
    },
  },
]);
