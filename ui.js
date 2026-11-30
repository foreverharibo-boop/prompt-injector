import { getInterval, getRepeat, MAX_INTERVAL, normalizeInterval, normalizeRepeat, setIntervalForPrompt, setScheduleForPrompt } from './schedule.js';

const INSTALLED = Symbol.for('prompt-injector.ui.v1');
const HELP = '사용자 메시지 기준 · 1 = 매번 · 0 = 끄기 · 주기 5 / 연속 2 = 5·6, 10·11번째에 주입';
const toggleHooks = new WeakMap();

function fieldId(manager, kind = 'interval') {
    return `${manager.configuration.prefix}prompt_injector_${kind}`;
}

function makeInput(id, name, value, repeat = false) {
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'text_pole pi-interval';
    input.min = repeat ? '1' : '0';
    input.max = String(MAX_INTERVAL);
    input.step = '1';
    input.inputMode = 'numeric';
    input.id = id;
    input.value = String(value);
    input.setAttribute('aria-label', `${name || '프롬프트'} ${repeat ? '연속 주입' : '삽입 주기'}`);
    input.title = HELP;
    // Keep editor input gestures local to the scheduling controls.
    for (const event of ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick']) {
        input.addEventListener(event, e => e.stopPropagation());
    }
    input.addEventListener('keydown', event => {
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
    });
    return input;
}

function isEnabled(manager, identifier) {
    return !manager.isPromptDisabledForActiveCharacter(identifier);
}

function displayInterval(manager, prompt) {
    return isEnabled(manager, prompt.identifier) ? getInterval(prompt) : 0;
}

function syncEditor(manager, prompt) {
    const save = document.getElementById(`${manager.configuration.prefix}prompt_manager_popup_entry_form_save`);
    const input = document.getElementById(fieldId(manager));
    if (!input || save?.dataset.pmPrompt !== prompt.identifier) return;
    input.value = String(displayInterval(manager, prompt));
    input.disabled = Boolean(prompt.marker) || !isEnabled(manager, prompt.identifier);
    const repeat = document.getElementById(fieldId(manager, 'repeat'));
    if (repeat) {
        repeat.value = String(getRepeat(prompt));
        repeat.max = String(Math.max(1, getInterval(prompt)));
        repeat.disabled = input.disabled || input.value === '0';
    }
}

// ST's native toggle remains authoritative. Disabling keeps a configured N so
// a temporary toggle-off doesn't erase it; an explicit frequency 0 resets to 1
// when the user enables the prompt again.
function installToggleHook(manager) {
    let hook = toggleHooks.get(manager);
    if (hook && manager.handleToggle === hook.wrapped) return hook;
    const original = manager.handleToggle;
    const wrapped = function (event) {
        const id = event.target.closest('[data-pm-identifier]')?.dataset.pmIdentifier;
        const prompt = manager.getPromptById(id);
        if (prompt && !prompt.marker && !isEnabled(manager, id) && getInterval(prompt) === 0) {
            setIntervalForPrompt(prompt, 1);
        }
        const result = original.call(this, event);
        if (prompt) syncEditor(manager, prompt);
        return result;
    };
    hook = { original, wrapped };
    toggleHooks.set(manager, hook);
    manager.handleToggle = wrapped;
    return hook;
}

function storeSchedule(manager, prompt, value, repeat, identifier = prompt.identifier) {
    const interval = setScheduleForPrompt(prompt, value, repeat);
    if (interval === 0) {
        const entry = manager.getPromptOrderEntry(manager.activeCharacter, identifier);
        if (entry) entry.enabled = false;
    }
    return interval;
}

function updatePositionRow(manager) {
    const position = document.getElementById(`${manager.configuration.prefix}prompt_manager_popup_entry_form_injection_position`);
    const row = position?.closest('.completion_prompt_manager_popup_entry_form_control')?.parentElement;
    if (!row) return;
    row.classList.add('pi-position-row');
    row.classList.toggle('pi-in-chat', position.value === '1');
}

function mountEditor(manager, prompt) {
    const prefix = manager.configuration.prefix;
    const position = document.getElementById(`${prefix}prompt_manager_popup_entry_form_injection_position`);
    const positionBlock = position?.closest('.completion_prompt_manager_popup_entry_form_control');
    if (!positionBlock) return;
    positionBlock.classList.add('pi-position-control');
    let after = positionBlock;
    for (const kind of ['interval', 'repeat']) {
        const isRepeat = kind === 'repeat';
        let block = document.getElementById(`${fieldId(manager, kind)}_block`);
        if (!block) {
            block = document.createElement('div');
            block.id = `${fieldId(manager, kind)}_block`;
            block.className = 'pi-editor completion_prompt_manager_popup_entry_form_control';
            const label = document.createElement('label');
            label.htmlFor = fieldId(manager, kind);
            label.textContent = isRepeat ? '연속 주입' : '삽입 주기';
            label.title = `${HELP}\n스와이프·재생성·계속 쓰기는 같은 차례로 계산해.`;
            const input = makeInput(fieldId(manager, kind), prompt.name, 1, isRepeat);
            const help = document.createElement('small');
            help.id = `${fieldId(manager, kind)}_help`;
            help.textContent = isRepeat ? '턴 연속' : '턴마다 · 0 끄기';
            input.setAttribute('aria-describedby', help.id);
            input.addEventListener('change', () => {
                const period = document.getElementById(fieldId(manager));
                const count = document.getElementById(fieldId(manager, 'repeat'));
                period.value = String(normalizeInterval(period.value));
                count.max = String(Math.max(1, Number(period.value)));
                count.value = String(normalizeRepeat(count.value, period.value));
                count.disabled = period.disabled || period.value === '0';
            });
            block.append(label, input, help);
            after.after(block);
            if (!isRepeat) position.addEventListener('change', () => updatePositionRow(manager));
        }
        block.hidden = false;
        const input = block.querySelector('input');
        input.value = String(isRepeat ? getRepeat(prompt) : displayInterval(manager, prompt));
        input.max = String(isRepeat ? Math.max(1, getInterval(prompt)) : MAX_INTERVAL);
        input.disabled = Boolean(prompt.marker) || !isEnabled(manager, prompt.identifier)
            || (isRepeat && getInterval(prompt) === 0);
        input.setAttribute('aria-label', `${prompt.name || '프롬프트'} ${isRepeat ? '연속 주입' : '삽입 주기'}`);
        input.title = prompt.marker ? '기본 정보 항목은 주기를 설정하지 않아.' : HELP;
        after = block;
    }
    updatePositionRow(manager);
}

// Keep the native list unchanged: only bind its existing on/off controls.
export function decorateList(manager) {
    if (!manager.listElement) return;
    const hook = installToggleHook(manager);
    for (const toggle of manager.listElement.querySelectorAll('.prompt-manager-toggle-action')) {
        toggle.removeEventListener('click', hook.original);
        toggle.addEventListener('click', hook.wrapped);
    }
}

export function installUIHooks(prototype) {
    if (prototype[INSTALLED]) return false;
    for (const method of ['loadPromptIntoEditForm', 'updatePromptWithPromptEditForm', 'renderPromptManagerListItems', 'clearEditForm', 'showPopup', 'hidePopup']) {
        if (typeof prototype[method] !== 'function') throw new Error(`Prompt Manager method missing: ${method}`);
    }
    const load = prototype.loadPromptIntoEditForm;
    const update = prototype.updatePromptWithPromptEditForm;
    const render = prototype.renderPromptManagerListItems;
    const clear = prototype.clearEditForm;
    const show = prototype.showPopup;
    const hide = prototype.hidePopup;
    prototype.loadPromptIntoEditForm = function (prompt, ...args) {
        const result = load.call(this, prompt, ...args);
        mountEditor(this, prompt);
        return result;
    };
    prototype.updatePromptWithPromptEditForm = function (prompt, ...args) {
        const result = update.call(this, prompt, ...args);
        const input = document.getElementById(fieldId(this));
        if (input && !input.disabled && !prompt.marker) {
            const save = document.getElementById(`${this.configuration.prefix}prompt_manager_popup_entry_form_save`);
            const repeat = document.getElementById(fieldId(this, 'repeat'));
            storeSchedule(this, prompt, input.value, repeat?.value, prompt.identifier ?? save?.dataset.pmPrompt);
        }
        return result;
    };
    prototype.clearEditForm = function (...args) {
        const result = clear.apply(this, args);
        for (const kind of ['interval', 'repeat']) {
            const block = document.getElementById(`${fieldId(this, kind)}_block`);
            if (block) { block.hidden = true; block.querySelector('input').disabled = true; }
        }
        return result;
    };
    // Only the prompt edit drawer: avoid height/opacity animation of a translucent
    // overlay while adding controls. Inspection and all other drawers stay native.
    prototype.showPopup = function (area = 'edit') {
        const popup = document.getElementById(`${this.configuration.prefix}prompt_manager_popup`);
        const edit = document.getElementById(`${this.configuration.prefix}prompt_manager_popup_edit`);
        if (area !== 'edit') {
            popup?.classList.remove('pi-editor-open');
            return show.call(this, area);
        }
        if (!popup || !edit || !document.getElementById(`${fieldId(this)}_block`)) return show.call(this, area);
        globalThis.$?.(popup).stop(true, true);
        popup.classList.add('pi-editor-open', 'openDrawer');
        popup.classList.remove('closedDrawer');
        edit.style.display = 'flex';
        popup.style.display = 'block';
    };
    prototype.hidePopup = function (...args) {
        const popup = document.getElementById(`${this.configuration.prefix}prompt_manager_popup`);
        if (!popup?.classList.contains('pi-editor-open')) return hide.apply(this, args);
        globalThis.$?.(popup).stop(true, true);
        popup.style.display = 'none';
        popup.classList.remove('pi-editor-open', 'openDrawer');
    };
    prototype.renderPromptManagerListItems = async function (...args) {
        const result = await render.apply(this, args);
        decorateList(this);
        return result;
    };
    Object.defineProperty(prototype, INSTALLED, { value: true });
    return true;
}
