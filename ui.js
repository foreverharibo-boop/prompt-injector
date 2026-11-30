import { countUserTurns, getInterval, isDue, MAX_INTERVAL, normalizeInterval, setIntervalForPrompt } from './schedule.js';

const INSTALLED = Symbol.for('prompt-injector.ui.v1');
const HELP = '1 = 매번 · 3 = 사용자 메시지 3·6·9번째에 · 0 = 끄기';
const toggleHooks = new WeakMap();
const expandedHelp = new WeakMap();
const listSnapshots = new WeakMap();

function fieldId(manager) {
    return `${manager.configuration.prefix}prompt_injector_interval`;
}

function makeInput(id, name, value) {
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'text_pole pi-interval';
    input.min = '0';
    input.max = String(MAX_INTERVAL);
    input.step = '1';
    input.inputMode = 'numeric';
    input.id = id;
    input.value = String(value);
    input.setAttribute('aria-label', `${name || '프롬프트'} 삽입 빈도`);
    input.title = HELP;
    // Native list sorting can start from anywhere on desktop.
    for (const event of ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick']) {
        input.addEventListener(event, e => e.stopPropagation());
    }
    input.addEventListener('keydown', event => {
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
    });
    input.addEventListener('change', () => { input.value = String(normalizeInterval(input.value)); });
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

function storeInterval(manager, prompt, value, identifier = prompt.identifier) {
    const interval = setIntervalForPrompt(prompt, value);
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
    let block = document.getElementById(`${fieldId(manager)}_block`);
    if (!block) {
        block = document.createElement('div');
        block.id = `${fieldId(manager)}_block`;
        block.className = 'pi-editor completion_prompt_manager_popup_entry_form_control';
        const label = document.createElement('label');
        label.htmlFor = fieldId(manager);
        label.textContent = '삽입 빈도';
        label.title = `${HELP}\n스와이프·재생성·계속 쓰기는 같은 차례로 계산해.`;
        const input = makeInput(fieldId(manager), prompt.name, 1);
        const help = document.createElement('small');
        help.id = `${fieldId(manager)}_help`;
        help.textContent = '0 끄기 · 1 매번';
        input.setAttribute('aria-describedby', help.id);
        block.append(label, input, help);
        positionBlock.after(block);
        position.addEventListener('change', () => updatePositionRow(manager));
    }
    block.hidden = false;
    const input = block.querySelector('input');
    input.value = String(displayInterval(manager, prompt));
    input.disabled = Boolean(prompt.marker) || !isEnabled(manager, prompt.identifier);
    input.setAttribute('aria-label', `${prompt.name || '프롬프트'} 삽입 빈도`);
    input.title = prompt.marker ? '기본 정보 항목은 주기를 설정하지 않아.' : HELP;
    updatePositionRow(manager);
}

function syncListRow(manager, prompt) {
    const prefix = manager.configuration.prefix;
    const input = document.getElementById(`${prefix}pi_${prompt.identifier}`);
    if (!input) return;
    const enabled = isEnabled(manager, prompt.identifier);
    input.value = String(displayInterval(manager, prompt));
    input.disabled = !enabled;
    const row = input.closest('[data-pm-identifier]');
    row?.classList.toggle(`${prefix}prompt_manager_prompt_disabled`, !enabled);
    const toggle = row?.querySelector('.prompt-manager-toggle-action');
    toggle?.classList.toggle('fa-toggle-on', enabled);
    toggle?.classList.toggle('fa-toggle-off', !enabled);
}

export function decorateList(manager, getChat) {
    const list = manager.listElement;
    if (!list) return;
    const prefix = manager.configuration.prefix;
    const turn = countUserTurns(getChat());
    const rows = [...list.querySelectorAll('[data-pm-identifier]')];
    const headerNode = list.querySelector(`.${prefix}prompt_manager_list_head`);
    const prompts = rows.map(row => manager.getPromptById(row.dataset.pmIdentifier));
    const key = JSON.stringify([turn, ...prompts.map(prompt => prompt ? [prompt.identifier, getInterval(prompt), isEnabled(manager, prompt.identifier)] : null)]);
    const previous = listSnapshots.get(list);
    if (previous?.key === key && previous.header === headerNode && rows.length === previous.rows.length
        && rows.every((row, i) => row === previous.rows[i] && prompts[i] === previous.prompts[i])) return;
    const hook = installToggleHook(manager);
    const hintId = `${prefix}prompt_injector_hint`;
    // Remove the old always-visible banner if updating in the same page.
    let hint = document.getElementById(hintId);
    if (!hint) {
        hint = document.createElement('div');
        hint.id = hintId;
        list.before(hint);
    }
    hint.className = 'pi-help';
    hint.hidden = !expandedHelp.get(manager);
    hint.textContent = `${HELP}\n꺼진 항목은 0으로 표시돼. 설정 후 프리셋 저장 버튼을 눌러 줘.`;
    const header = list.querySelector(`.${prefix}prompt_manager_list_head`);
    if (header) {
        header.querySelector('.pi-column-help')?.remove();
        header.classList.add('pi-grid-row');
        const cells = [...header.children];
        cells[0]?.classList.add('pi-name-cell');
        cells[1]?.classList.add('pi-controls-cell');
        cells[2]?.classList.add('pi-tokens-cell');
        const help = document.createElement('button');
        help.type = 'button';
        help.className = 'pi-column-help';
        help.textContent = '빈도';
        help.title = '삽입 빈도 도움말';
        help.setAttribute('aria-label', '삽입 빈도 도움말');
        help.setAttribute('aria-controls', hintId);
        help.setAttribute('aria-expanded', String(!hint.hidden));
        help.addEventListener('click', () => {
            hint.hidden = !hint.hidden;
            expandedHelp.set(manager, !hint.hidden);
            help.setAttribute('aria-expanded', String(!hint.hidden));
        });
        header.append(help);
    }
    for (const row of list.querySelectorAll('[data-pm-identifier]')) {
        const identifier = row.dataset.pmIdentifier;
        const prompt = manager.getPromptById(identifier);
        if (!prompt) continue;
        row.querySelector('.pi-list-field')?.remove();
        row.classList.add('pi-grid-row');
        const nameCell = row.querySelector(`.${prefix}prompt_manager_prompt_name`);
        if (!nameCell) continue;
        nameCell.classList.remove('pi-has-frequency');
        nameCell.classList.add('pi-name-cell');
        const controls = row.querySelector('.prompt_manager_prompt_controls')?.parentElement;
        controls?.classList.add('pi-controls-cell');
        row.querySelector('.prompt_manager_prompt_tokens')?.classList.add('pi-tokens-cell');
        const toggle = row.querySelector('.prompt-manager-toggle-action');
        if (toggle) {
            toggle.removeEventListener('click', hook.original);
            toggle.addEventListener('click', hook.wrapped);
        }
        if (prompt.marker) continue;
        const wrapper = document.createElement('div');
        wrapper.className = 'pi-list-field';
        const enabled = isEnabled(manager, identifier);
        const input = makeInput(`${prefix}pi_${identifier}`, prompt.name, displayInterval(manager, prompt));
        input.disabled = !enabled;
        wrapper.title = `사용자 메시지 ${turn}개 기준: ${!enabled ? '꺼짐 · 토글을 켜면 주기를 설정할 수 있어' : isDue(getInterval(prompt), turn) ? '주기 조건 충족' : '이번 차례 제외'}\n생성 종류 조건도 함께 적용돼.`;
        input.addEventListener('change', () => {
            const current = manager.getPromptById(identifier);
            if (current !== prompt || !isEnabled(manager, identifier)) return;
            storeInterval(manager, current, input.value);
            input.value = String(displayInterval(manager, current));
            input.disabled = !isEnabled(manager, identifier);
            syncEditor(manager, current);
            try {
                Promise.resolve(manager.saveServiceSettings()).catch(error => {
                    console.error('[Prompt Injector] Save failed', error);
                    globalThis.toastr?.error('삽입 빈도를 저장하지 못했어. 연결 상태를 확인해 줘.', '프롬프트 인젝터');
                });
                syncListRow(manager, current);
            } catch (error) {
                console.error('[Prompt Injector] Save failed', error);
                globalThis.toastr?.error('삽입 빈도를 저장하지 못했어.', '프롬프트 인젝터');
            }
        });
        wrapper.append(input);
        row.append(wrapper);
    }
    listSnapshots.set(list, { key, rows, prompts, header: headerNode });
}

export function installUIHooks(prototype, getChat) {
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
            storeInterval(this, prompt, input.value, prompt.identifier ?? save?.dataset.pmPrompt);
        }
        return result;
    };
    prototype.clearEditForm = function (...args) {
        const result = clear.apply(this, args);
        const block = document.getElementById(`${fieldId(this)}_block`);
        if (block) { block.hidden = true; block.querySelector('input').disabled = true; }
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
        decorateList(this, getChat);
        return result;
    };
    Object.defineProperty(prototype, INSTALLED, { value: true });
    return true;
}
