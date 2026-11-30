import test from 'node:test';
import assert from 'node:assert/strict';
import { countUserTurns, getInterval, installScheduleHooks, isDue, normalizeInterval, setIntervalForPrompt } from '../schedule.js';

test('intervals: 0 off, 1 every request, N on N/2N/3N, no periodic greeting', () => {
    assert.equal(isDue(0, 3), false);
    assert.equal(isDue(1, 0), true);
    assert.equal(isDue(3, 0), false);
    assert.deepEqual(Array.from({ length: 10 }, (_, n) => isDue(3, n)), [false, false, false, true, false, false, true, false, false, true]);
});
test('invalid imported/input values are bounded and never produce NaN', () => {
    for (const value of [undefined, null, '', NaN, Infinity, 'oops', true]) assert.equal(normalizeInterval(value), 1);
    assert.equal(normalizeInterval(-5), 0);
    assert.equal(normalizeInterval(3.9), 3);
    assert.equal(normalizeInterval('5'), 5);
    assert.equal(normalizeInterval(10000), 9999);
});
test('counts user messages including hidden ones; ignores greetings/system/assistant', () => {
    assert.equal(countUserTurns([{ is_user: false }, { is_user: true }, { is_user: true, is_system: true }, { is_system: true }, null]), 2);
});
test('swipes, continuations, retry and editing do not consume a turn; deleting and branching recompute', () => {
    const chat = [{ is_user: true }, { is_user: false, swipes: ['a'] }, { is_user: true }];
    assert.equal(countUserTurns(chat), 2);
    chat[1].swipes.push('b'); chat[1].mes = 'continued';
    assert.equal(countUserTurns(chat), 2);
    assert.equal(countUserTurns(structuredClone(chat)), 2);
    assert.equal(countUserTurns(chat.slice(0, 2)), 1);
    chat.pop(); assert.equal(countUserTurns(chat), 1);
    assert.equal(countUserTurns([]), 0);
});
test('configuration survives JSON export without touching content or enabled flags', () => {
    const prompt = { identifier: 'a', content: 'Keep me', enabled: false };
    setIntervalForPrompt(prompt, 5);
    const restored = JSON.parse(JSON.stringify(prompt));
    assert.equal(getInterval(restored), 5);
    assert.equal(restored.content, 'Keep me'); assert.equal(restored.enabled, false);
    assert.equal(getInterval({}), 1);
});
test('hooks reject incompatible managers before changing methods', () => {
    const prototype = { shouldTrigger() { return true; } };
    const original = prototype.shouldTrigger;
    assert.throws(() => installScheduleHooks(prototype, () => []), /missing/);
    assert.equal(prototype.shouldTrigger, original);
});
