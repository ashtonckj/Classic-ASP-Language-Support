// Runs the integration tests in several VS Code windows at once.
//
//     node scripts/run-integration.mjs [vscode-test options, e.g. --grep Tab]
//
// Two windows, or one on a machine with fewer than eight cores (a CI runner),
// which is the same as running `npx vscode-test`. Measured on 20 cores, three
// windows were slower than two, and starved each other enough to fail tests.
// ASP_TEST_WINDOWS=n overrides that. The files are shared out by how long they
// take, longest first, so the windows finish at about the same time.

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tests = join(root, 'out', 'test', 'integration');

/** About how many seconds the slow files take; any other counts as 1. Only the balance depends on it. */
const SECONDS = {
    quoteAutoClose: 37, emmetTab: 9, htmlLanguageFeatures: 5, embeddedZones: 5,
    autoCloseTag: 2, blockMatch: 2, includeLiveBuffer: 2, emmet: 2, enterTab: 2, missingSet: 2, jsQuickFixes: 2,
};
const files = readdirSync(tests).filter(f => f.endsWith('.test.js'))
    .map(f => ({ path: join(tests, f), seconds: SECONDS[f.replace('.test.js', '')] ?? 1 }))
    .sort((a, b) => b.seconds - a.seconds);

const wanted = Number(process.env.ASP_TEST_WINDOWS) || (availableParallelism() >= 8 ? 2 : 1);
const windows = Array.from({ length: Math.max(1, Math.min(wanted, files.length)) }, () => ({ files: [], seconds: 0 }));
for (const file of files) {
    const emptiest = windows.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    emptiest.files.push(file.path);
    emptiest.seconds += file.seconds;
}

// Downloaded once here, or every window would download it at the same time.
const vscode = await downloadAndUnzipVSCode({ version: 'stable', extensionDevelopmentPath: root });
const started = Date.now();
let passing = 0;

const codes = await Promise.all(windows.map((window, i) => new Promise(done => {
    const child = spawn(process.execPath, [join(root, 'node_modules/@vscode/test-cli/out/bin.mjs'), ...process.argv.slice(2)], {
        cwd: root,
        env: {
            ...process.env,
            ASP_TEST_FILES: JSON.stringify(window.files),
            ASP_TEST_USER_DATA: join(root, '.vscode-test', `user-data-${i + 1}`),
            ASP_TEST_VSCODE: vscode,
        },
    });
    // Held until the window closes, so the windows' reports do not mix.
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    child.on('close', code => {
        passing += Number(/(\d+) passing/.exec(output)?.[1] ?? 0);
        console.log(`\n===== window ${i + 1} of ${windows.length}: exit code ${code}, ${Math.round((Date.now() - started) / 1000)} s =====\n${output}`);
        done(code ?? 1);
    });
})));

console.log(`${passing} integration tests passed in ${windows.length} window(s), ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(codes.every(code => code === 0) ? 0 : 1);
