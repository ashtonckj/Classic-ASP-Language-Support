import * as assert from 'assert';
import * as vscode from 'vscode';
import { typeText } from './_typing';

// Typing `function(` or a call in a <script> block once made the JavaScript
// providers throw on every keystroke: an unnamed function broke the Outline, and
// a '(' handed to TypeScript as a trigger character lost the suggestion list.
// The shapes themselves are unit-tested, in jsCompletionTrigger.test.ts and
// jsDocumentSymbols.test.ts. The providers answer from a worker thread, which
// swallows such a throw, so what this looks for is the answer itself.

suite('Half-typed JavaScript still gets answers (integration)', () => {

    teardown(async () => {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('typing function( and then a call keeps the Outline and the suggestions', async () => {
        const doc = await vscode.workspace.openTextDocument({
            language: 'asp', content: '<script>\nfunction addRow(label) { return label; }\n\n</script>\n',
        });
        const editor = await vscode.window.showTextDocument(doc);

        for (const typed of ['function(', 'addRow(']) {
            await editor.edit(edit => edit.replace(doc.lineAt(2).range, ''));
            editor.selection = new vscode.Selection(2, 0, 2, 0);
            for (const ch of typed) { await typeText(ch); }

            const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>('vscode.executeDocumentSymbolProvider', doc.uri);
            assert.ok(symbols?.some(s => s.name === 'addRow'), `the Outline is gone after ${typed}`);

            const list = await vscode.commands.executeCommand<vscode.CompletionList>(
                'vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(2, typed.length), '(');
            const labels = list.items.map(item => typeof item.label === 'string' ? item.label : item.label.label);
            // After `function(` a parameter name is expected, so nothing is offered there.
            // parseInt is not in the page, so VS Code's word suggestions cannot be what offers it.
            if (typed === 'addRow(') { assert.ok(labels.includes('parseInt'), `no suggestions after ${typed}`); }
        }
    });
});
