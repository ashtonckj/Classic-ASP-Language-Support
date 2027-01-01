export function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Polls until `check` holds, and says whether it did before the time ran out.
 * Use it instead of a fixed sleep: it ends as soon as the editor has caught up,
 * and still allows a busy machine the whole `timeoutMs`.
 */
export async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 6000, everyMs = 20): Promise<boolean> {
    const started = Date.now();
    while (!(await check())) {
        if (Date.now() - started >= timeoutMs) { return false; }
        await sleep(everyMs);
    }
    return true;
}
