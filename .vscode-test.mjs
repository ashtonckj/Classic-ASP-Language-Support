import { defineConfig } from '@vscode/test-cli';

// Integration tests run inside a REAL VS Code Extension Host — use these for
// anything that needs live editor behaviour (the Enter/Tab keybinding handlers,
// commands, providers driven end-to-end). They are separate from the fast unit
// tests in src/test/unit/ (plain mocha + a `vscode` stub, run via `npm run
// test:unit`), so this config deliberately scopes to out/test/integration only.
//
// scripts/run-integration.mjs starts this config several times at once, each
// with its own share of the files and its own user data folder, so that one
// window's settings never reach another. Without those variables (a plain
// `npx vscode-test`) it runs every file in one window.
const { ASP_TEST_FILES, ASP_TEST_USER_DATA, ASP_TEST_VSCODE } = process.env;

export default defineConfig({
    files: ASP_TEST_FILES ? JSON.parse(ASP_TEST_FILES) : 'out/test/integration/**/*.test.js',
    version: 'stable',
    ...(ASP_TEST_VSCODE && { useInstallation: { fromPath: ASP_TEST_VSCODE } }),
    // Keep other extensions out so nothing else claims the global `type` command
    // or otherwise interferes; the extension under test is still loaded.
    // Several test windows cover each other, and Chromium slows covered ones down.
    launchArgs: ['--disable-extensions', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling',
        ...(ASP_TEST_USER_DATA ? [`--user-data-dir=${ASP_TEST_USER_DATA}`] : [])],
    mocha: {
        ui: 'tdd',
        timeout: 60000,
        // Waits for the extension to activate before any test runs. It declares
        // onLanguage:asp, so it does not exist until something opens an .asp
        // document, and activating takes about a second — long enough that the
        // first test of several suites used to act on an editor with no
        // providers registered yet, and simply see the command do nothing.
        //
        // The file has to export `mochaGlobalSetup`: @vscode/test-cli requires
        // it and awaits that export itself, and does not pass mocha's root-hook
        // plumbing through, so a `mochaHooks` export is silently ignored.
        require: './out/test/integration/_activate.js',
    },
});
