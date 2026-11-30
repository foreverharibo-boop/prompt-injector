export const CONFIG_KEY = 'prompt_injector';
export const MAX_INTERVAL = 9999;

export function normalizeInterval(value) {
    if (value === '' || value == null || typeof value === 'boolean') return 1;
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(MAX_INTERVAL, Math.max(0, Math.floor(number))) : 1;
}

export function getInterval(prompt) {
    return normalizeInterval(prompt?.[CONFIG_KEY]?.interval);
}

export function normalizeRepeat(value, interval) {
    const limit = Math.max(1, normalizeInterval(interval));
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(limit, Math.max(1, Math.floor(number))) : 1;
}

export function getRepeat(prompt) {
    return normalizeRepeat(prompt?.[CONFIG_KEY]?.repeat, getInterval(prompt));
}

export function setScheduleForPrompt(prompt, value, repeat) {
    const interval = normalizeInterval(value);
    prompt[CONFIG_KEY] = { version: 2, interval, repeat: normalizeRepeat(repeat, interval) };
    return interval;
}

export function setIntervalForPrompt(prompt, value) {
    return setScheduleForPrompt(prompt, value, getRepeat(prompt));
}

// Count the full chat, including hidden user messages. No mutable counter means
// reloads, forks, edits, failed requests, swipes and continuations cannot drift.
export function countUserTurns(chat) {
    if (!Array.isArray(chat)) return 0;
    // ST uses is_system=true to hide messages too; do not filter on it.
    return chat.reduce((count, message) => count + (message?.is_user === true ? 1 : 0), 0);
}

export function isDue(interval, turn, repeat = 1) {
    interval = normalizeInterval(interval);
    if (interval === 0) return false;
    if (interval === 1) return true;
    // First burst starts at N, then 2N, 3N... Never wrap into the initial wait.
    return turn >= interval && turn % interval < normalizeRepeat(repeat, interval);
}

const INSTALLED = Symbol.for('prompt-injector.schedule.v1');

/** Patch preparation, never saved prompt contents/order/enabled flags. */
export function installScheduleHooks(prototype, getChat) {
    if (prototype[INSTALLED]) return false;
    for (const method of ['shouldTrigger', 'preparePrompt', 'getPromptById']) {
        if (typeof prototype[method] !== 'function') throw new Error(`Prompt Manager method missing: ${method}`);
    }
    const originalShouldTrigger = prototype.shouldTrigger;
    const originalPreparePrompt = prototype.preparePrompt;

    const allowed = (manager, prompt) => {
        if (!prompt || prompt.extension) return true;
        const source = manager.getPromptById(prompt.identifier) ?? prompt;
        // Structural markers (history, world info, character fields) are not
        // ordinary instructions and must never be accidentally removed.
        if (source.marker) return true;
        const interval = getInterval(source);
        if (interval === 1) return true;
        return isDue(interval, countUserTurns(getChat()), getRepeat(source));
    };

    prototype.shouldTrigger = function (prompt, generationType) {
        return originalShouldTrigger.call(this, prompt, generationType) && allowed(this, prompt);
    };
    prototype.preparePrompt = function (prompt, ...args) {
        const result = originalPreparePrompt.call(this, prompt, ...args);
        // Main Prompt needs its empty anchor for other extensions. Also cover
        // character-card overrides, which are applied AFTER getPromptCollection.
        if (result && !allowed(this, prompt)) result.content = '';
        return result;
    };
    Object.defineProperty(prototype, INSTALLED, { value: true });
    return true;
}
