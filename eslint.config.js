import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import babelParser from '@babel/eslint-parser';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

// typescript-eslint doesn't run on TypeScript 7 yet -- it has a hard guard
// against it (tracked at https://github.com/typescript-eslint/typescript-eslint/issues/10940),
// present in every one of its packages, not just the convenience wrapper.
// Type-checking still happens via `svelte-check`/`tsc` (`npm run check`),
// which does support TS 7. For ESLint we fall back to Babel's TypeScript
// syntax preset: it parses TS syntax (so ordinary, non-type-aware rules
// still apply) without touching the `typescript` package's compiler API.
const tsAwareParserOptions = {
	requireConfigFile: false,
	babelOptions: {
		// Force @babel/eslint-parser's synchronous path: otherwise it offloads
		// parsing to a worker_threads Worker (to resolve babel config files
		// asynchronously), and svelte-eslint-parser forwards the whole options
		// object -- parser reference included -- to that worker's postMessage,
		// which can't structured-clone a function and throws.
		babelrc: false,
		configFile: false,
		// That same sync path also bypasses `presets` entirely -- it calls
		// @babel/parser directly and only reads parserOpts.plugins, so the
		// TypeScript syntax plugin has to be listed here, not as a preset.
		parserOpts: {
			plugins: ['typescript']
		}
	}
};

// Without type-aware linting, these two rules produce false positives on
// perfectly valid TypeScript: no-undef can't see ambient/global types (e.g.
// the `App` namespace in src/app.d.ts), and no-unused-vars can't see a
// binding that's only used in a type position (Babel strips type
// annotations before ESLint's scope analysis runs). `tsc`/svelte-check
// (`npm run check`) is what actually catches both of those for real.
const noTypeInfoRules = /** @type {const} */ ({
	'no-undef': 'off',
	'no-unused-vars': 'off'
});

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	js.configs.recommended,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		files: ['**/*.ts', '**/*.svelte.ts'],
		languageOptions: {
			parser: babelParser,
			parserOptions: tsAwareParserOptions,
			globals: { ...globals.browser, ...globals.node }
		},
		rules: noTypeInfoRules
	},
	{
		files: ['**/*.js', '**/*.svelte.js', '**/*.mjs'],
		languageOptions: {
			globals: { ...globals.browser, ...globals.node }
		}
	},
	{
		files: ['**/*.svelte'],
		languageOptions: {
			parserOptions: {
				extraFileExtensions: ['.svelte'],
				parser: babelParser,
				...tsAwareParserOptions
			},
			globals: { ...globals.browser, ...globals.node }
		},
		rules: noTypeInfoRules
	},
	{
		// Override or add rule settings here, such as:
		// 'svelte/button-has-type': 'error'
		rules: {}
	}
);
