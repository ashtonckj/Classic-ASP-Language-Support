import * as assert from 'assert';
import * as ts from 'typescript';
import * as vscode from 'vscode';
import { JsCompletionProvider } from '../../js/jsCompletionProvider';
import {
    disposeJsLanguageService,
    getJsLanguageService,
    isTsTriggerCharacter,
} from '../../js/jsUtils';
import { disposeAnalysisWorkers } from '../../workers/analysisClient';
import { fakeDocument } from './_helpers';

// Typing '(' in a <script> block halted the Extension Development Host.
//
// VS Code registers '(' as a completion trigger character so the suggestion
// list reopens on a call, and hands that character to the provider. TypeScript's
// completion API accepts a much smaller set: its isValidTrigger switch has no
// case for '(' and falls through to Debug.assertNever, whose fail() begins with
// a `debugger;` statement and then throws. So every '(' stopped a debug session
// on that line, and outside one the throw was swallowed by the service wrapper,
// silently costing the completion list.
//
// These tests hook Debug.assertNever as well as Debug.fail: assertNever reaches
// fail through the module's own local binding, which a hook on the exported
// Debug.fail cannot intercept.

const VS_CODE_TRIGGERS = ['.', '('];

interface Trip { char: string; detail: string; }

/** Records every assertion the language service trips, and keeps throwing. */
function recordAssertions(trips: Trip[], char: string): () => void {
    const debug = (ts as any).Debug;
    const { assertNever, fail, assert: assertTrue } = debug;
    debug.assertNever = function (member: unknown, ...rest: unknown[]) {
        trips.push({ char, detail: JSON.stringify(member) });
        return assertNever.call(this, member, ...rest);
    };
    debug.fail = function (message: unknown, ...rest: unknown[]) {
        trips.push({ char, detail: String(message) });
        return fail.call(this, message, ...rest);
    };
    debug.assert = function (condition: unknown, ...rest: unknown[]) {
        if (!condition) { trips.push({ char, detail: String(rest[0]) }); }
        return assertTrue.call(this, condition, ...rest);
    };
    return () => { Object.assign(debug, { assertNever, fail, assert: assertTrue }); };
}

/** Asks for completions at the end of `marker`, as the provider would. */
function completionsAfter(script: string, marker: string, trigger: string | undefined) {
    const doc = `<script>\n${script}\n</script>\n`;
    const caret = doc.indexOf(marker) + marker.length;
    const svc = getJsLanguageService();
    svc.loadPage(doc);
    return svc.getCompletions(caret, trigger);
}

after(() => { disposeJsLanguageService(); disposeAnalysisWorkers(); });

describe('A VS Code trigger character never trips a TypeScript assertion', () => {
    // Each is a place a '(' is genuinely typed in a Classic ASP page.
    const SCRIPTS: Array<[string, string]> = [
        ['alert(',                          'alert('],
        ['function(',                       'function('],
        ['var f = function(',               'function('],
        ['document.getElementById(',        'getElementById('],
        ['if (x) { foo(',                   'foo('],
        ['window.attachEvent("onload", (',  '", ('],
        ['function foo(',                   'foo('],
        ['function o() { function(',        '{ function('],
        ['var x = (',                       '= ('],
        ['function',                        'function'],
    ];

    for (const [script, marker] of SCRIPTS) {
        it(`survives ${VS_CODE_TRIGGERS.join(' and ')} after ${JSON.stringify(script)}`, () => {
            const trips: Trip[] = [];
            for (const trigger of VS_CODE_TRIGGERS) {
                const restore = recordAssertions(trips, trigger);
                try {
                    completionsAfter(script, marker, trigger);
                } finally {
                    restore();
                }
            }
            assert.deepStrictEqual(
                trips, [],
                `TypeScript rejected the trigger character: ${JSON.stringify(trips)}`,
            );
        });
    }

    it('still offers a list after a call paren, rather than losing it to a throw', () => {
        const info = completionsAfter('alert(', 'alert(', '(');
        assert.ok(info, 'no CompletionInfo at all — the throw was swallowed again');
        assert.ok(
            info.entries.length > 100,
            `expected the usual global list; got ${info.entries.length} entries`,
        );
    });

    it('still narrows to members after a dot', () => {
        const info = completionsAfter('document.', 'document.', '.');
        assert.ok(info, 'no CompletionInfo after a dot');
        const names = info.entries.map(e => e.name);
        assert.ok(names.includes('getElementById'), 'document members should be offered');
        assert.ok(!names.includes('alert'), 'a dot must not offer globals');
    });
});

describe('isTsTriggerCharacter matches TypeScript CompletionsTriggerCharacter', () => {
    it('accepts exactly the characters TypeScript does', () => {
        const accepted = ['.', '"', "'", '`', '/', '@', '<', '#', ' '];
        // '(' is registered by this extension; '[' and ',' are the neighbouring
        // characters most likely to be added to that registration later.
        const rejected = ['(', '[', ',', ')', '=', 'a', '', undefined];
        assert.deepStrictEqual([...accepted, ...rejected].filter(isTsTriggerCharacter), accepted);
    });
});

// TypeScript offers a function that has no name yet — the moment after
// `function` is typed and before the name is — as a global completion whose
// name is the empty string. Turned into a CompletionItem that is an item with
// no label, which VS Code drops with "did IGNORE invalid completion item from
// ashtonckj.classic-asp-language-support" in the log. The provider filters it,
// and this records the upstream behaviour that makes the filter necessary, so
// the filter is not later removed as pointless.
describe('An unnamed function does not reach the suggest widget', () => {

    /** True when the raw TypeScript entries include one with no name. */
    function hasNamelessEntry(script: string, caretMarker: string): boolean {
        const doc   = `<script>\n${script}\n</script>\n`;
        const caret = doc.indexOf(caretMarker) + caretMarker.length;
        const svc = getJsLanguageService();
        svc.loadPage(doc);
        const info = svc.getCompletions(caret, undefined);
        return (info?.entries ?? []).some(entry => entry.name === '');
    }

    it('is what TypeScript really returns for a half-typed function', () => {
        assert.ok(
            hasNamelessEntry('function', '<script>'),
            'TypeScript no longer offers a nameless entry — the provider filter may be removable',
        );
    });

    it('is not returned once the function has a name', () => {
        assert.ok(!hasNamelessEntry('function add() {}', '<script>'));
        assert.ok(!hasNamelessEntry('var x = 1;', '<script>'));
    });

    it('is dropped by the provider, and so are the stand-ins for ASP blocks', async () => {
        const page = '<script>\nvar id = <%= userId %>;\nfunction addRow() {}\n\nfunction\n</script>\n';
        const document = fakeDocument(page);
        const list = await new JsCompletionProvider().provideCompletionItems(
            document, document.positionAt(page.indexOf('\n\nfunction') + 1),
            new vscode.CancellationTokenSource().token, { triggerKind: 0 } as vscode.CompletionContext,
        );
        const labels = (list?.items ?? []).map(item => item.label as string);
        assert.ok(labels.includes('addRow'), 'the page\'s own function should be offered');
        assert.deepStrictEqual(labels.filter(label => label === '' || label.startsWith('_asp')), []);
    });
});
