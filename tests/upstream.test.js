import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { installScheduleHooks, setIntervalForPrompt, setScheduleForPrompt } from '../schedule.js';

const root = process.env.ST_SOURCE_DIR;
test('real SillyTavern PromptManager + OpenAI preparation integration', { skip: !root }, async t => {
    // Load unmodified upstream method bodies, replacing only browser imports.
    const pm = fs.readFileSync(path.join(root, 'public/scripts/PromptManager.js'), 'utf8')
        .replace(/^import .*;\n/gm, '').replace(/export class /g, 'class ').replace(/export const /g, 'const ').replace(/export \{[\s\S]*?\};\s*$/, '');
    const openai = fs.readFileSync(path.join(root, 'public/scripts/openai.js'), 'utf8');
    const start = openai.indexOf('async function preparePromptsForChatCompletion(');
    const end = openai.indexOf('\n/**', start);
    const sandbox = {
        console, structuredClone,
        debounce: fn => fn, debounce_timeout: { relaxed: 0 }, t: strings => strings[0],
        substituteParams: value => value ?? '',
        power_user: {}, oai_settings: {}, formatWorldInfo: value => value ?? '',
    };
    vm.createContext(sandbox);
    vm.runInContext(`${pm}\nthis.PM = PromptManager;\n${openai.slice(start, end)}\nthis.prepare = preparePromptsForChatCompletion;`, sandbox);
    const manager = new sandbox.PM();
    sandbox.promptManager = manager;
    let chat = [];
    installScheduleHooks(sandbox.PM.prototype, () => chat);
    manager.activeCharacter = { id: 1 };
    const prompts = [
        { identifier: 'main', system_prompt: true, content: 'Main instruction', role: 'system' },
        { identifier: 'jailbreak', system_prompt: true, content: 'Post instruction', role: 'system' },
        { identifier: 'relative', system_prompt: false, content: 'Relative instruction', role: 'user', injection_position: 0 },
        { identifier: 'absolute', system_prompt: false, content: 'Absolute instruction', role: 'assistant', injection_position: 1, injection_depth: 4, injection_order: 77 },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'worldInfoBefore', marker: true },
    ];
    for (const prompt of prompts) setIntervalForPrompt(prompt, 3);
    manager.serviceSettings = { prompts, prompt_order: [{ character_id: 1, order: prompts.map(p => ({ identifier: p.identifier, enabled: true })) }] };
    const prepare = type => sandbox.prepare({ extensionPrompts: {}, type, systemPromptOverride: 'Card main override', jailbreakPromptOverride: 'Card post override', worldInfoBefore: 'World info' });
    const source = JSON.stringify(manager.serviceSettings);
    await t.test('off turn excludes both relative and in-chat prompts, including card overrides', async () => {
        chat = [{ is_user: true }, { is_user: true }];
        const result = await prepare('normal');
        assert.equal(result.get('main').content, '');
        assert.equal(result.has('jailbreak'), false);
        assert.equal(result.has('relative'), false);
        assert.equal(result.has('absolute'), false);
        assert.equal(result.has('chatHistory'), true);
        assert.equal(result.get('worldInfoBefore').content, 'World info');
    });
    await t.test('due turn keeps roles/depth/order and character overrides for every generation type', async () => {
        chat.push({ is_user: true, is_system: true });
        for (const type of ['normal', 'swipe', 'regenerate', 'continue', 'quiet', 'impersonate']) {
            const result = await prepare(type);
            assert.equal(result.get('main').content, 'Card main override');
            assert.equal(result.get('jailbreak').content, 'Card post override');
            assert.equal(result.get('relative').role, 'user');
            assert.equal(result.get('absolute').role, 'assistant');
            assert.equal(result.get('absolute').injection_depth, 4);
            assert.equal(result.get('absolute').injection_order, 77);
        }
        assert.equal(JSON.stringify(manager.serviceSettings), source);
    });
    await t.test('consecutive injection includes full bursts and preserves empty main anchors outside them', async () => {
        for (const prompt of prompts) setScheduleForPrompt(prompt, 5, 2);
        for (const turn of [0, 1, 4, 5, 6, 7, 9, 10, 11, 12]) {
            chat = Array.from({ length: turn }, () => ({ is_user: true }));
            const due = [5, 6, 10, 11].includes(turn);
            for (const type of ['normal', 'swipe', 'regenerate', 'continue']) {
                const result = await prepare(type);
                assert.equal(result.has('relative'), due);
                assert.equal(result.has('absolute'), due);
                assert.equal(result.get('main').content, due ? 'Card main override' : '');
                assert.equal(result.has('jailbreak'), due);
                assert.equal(result.has('chatHistory'), true);
            }
        }
        for (const prompt of prompts) setScheduleForPrompt(prompt, 3, 1);
        chat = Array.from({ length: 3 }, () => ({ is_user: true }));
    });
    await t.test('existing trigger and enabled settings still win', async () => {
        prompts[2].injection_trigger = ['normal'];
        manager.serviceSettings.prompt_order[0].order[3].enabled = false;
        const result = await prepare('swipe');
        assert.equal(result.has('relative'), false);
        assert.equal(result.has('absolute'), false);
        assert.equal((await prepare('normal')).has('relative'), true);
    });
    await t.test('switching preset and chat uses their own current values without cached state', async () => {
        const second = structuredClone(manager.serviceSettings);
        second.prompts.forEach(p => setIntervalForPrompt(p, 2));
        manager.serviceSettings = second;
        assert.equal((await prepare('normal')).has('relative'), false);
        chat = [{ is_user: true }, { is_user: true }];
        assert.equal((await prepare('normal')).has('relative'), true);
        chat = chat.slice(0, 1);
        assert.equal((await prepare('normal')).has('relative'), false);
    });
    await t.test('zero remains excluded after card override; repeated installation is a no-op', async () => {
        setIntervalForPrompt(manager.getPromptById('main'), 0);
        assert.equal((await prepare('normal')).get('main').content, '');
        assert.equal(installScheduleHooks(sandbox.PM.prototype, () => []), false);
    });
});
