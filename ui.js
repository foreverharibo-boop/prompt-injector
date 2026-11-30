import { countUserTurns, getInterval, isDue, MAX_INTERVAL, normalizeInterval, setIntervalForPrompt } from './schedule.js';

const INSTALLED = Symbol.for('prompt-injector.ui.v1');
const HELP = '1 = 매번 · 3 = 사용자 메시지 3·6·9번째에 · 0 = 제외';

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

function mountEditor(manager, prompt) {
    const prefix = manager.configuration.prefix;
    const textArea = document.getElementById(`${prefix}prompt_manager_popup_entry_form_prompt`);
    if (!textArea) return;
    document.getElementById(`${fieldId(manager)}_block`)?.remove();
    const block = document.createElement('div');
    block.id = `${fieldId(manager)}_block`;
    block.className = 'pi-editor';
    const label = document.createElement('label');
    label.htmlFor = fieldId(manager);
    label.textContent = '삽입 빈도';
    const line = document.createElement('div');
    line.className = 'pi-editor-line';
    const input = makeInput(fieldId(manager), prompt.name, getInterval(prompt));
    input.disabled = Boolean(prompt.marker);
    const unit = document.createElement('span');
    unit.textContent = '번마다';
    line.append(input, unit);
    const help = document.createElement('small');
    help.id = `${fieldId(manager)}_help`;
    help.textContent = prompt.marker ? '대화 기록·캐릭터 정보 같은 기본 항목은 주기를 설정하지 않아.' : `${HELP}\n스와이프·재생성·계속 쓰기는 같은 차례로 계산해.`;
    input.setAttribute('aria-describedby', help.id);
    block.append(label, line, help);
    textArea.insertAdjacentElement('afterend', block);
}

export function decorateList(manager, getChat) {
    const list = manager.listElement;
    if (!list) return;
    const prefix = manager.configuration.prefix;
    const turn = countUserTurns(getChat());
    const hintId = `${prefix}prompt_injector_hint`;
    let hint = document.getElementById(hintId);
    if (!hint) {
        hint = document.createElement('div');
        hint.id = hintId;
        hint.className = 'pi-hint';
        list.before(hint);
    }
    hint.textContent = `프롬프트 인젝터 · ${HELP}\n변경 후 프리셋 저장 버튼으로 저장해 줘.`;
    hint.title = '전체 채팅의 사용자 메시지 수를 기준으로 해. 숨긴 메시지도 포함해. 변경 후 프리셋 저장 버튼을 누르면 프리셋 파일에도 보관돼.';
    for (const row of list.querySelectorAll('[data-pm-identifier]')) {
        const identifier = row.dataset.pmIdentifier;
        const prompt = manager.getPromptById(identifier);
        if (!prompt || prompt.marker) continue;
        row.querySelector('.pi-list-field')?.remove();
        const nameCell = row.querySelector(`.${prefix}prompt_manager_prompt_name`);
        if (!nameCell) continue;
        nameCell.classList.add('pi-has-frequency');
        const wrapper = document.createElement('label');
        wrapper.className = 'pi-list-field';
        const label = document.createElement('span');
        label.textContent = '빈도';
        const input = makeInput(`${prefix}pi_${identifier}`, prompt.name, getInterval(prompt));
        const interval = getInterval(prompt);
        const enabled = !manager.isPromptDisabledForActiveCharacter(identifier);
        wrapper.title = `사용자 메시지 ${turn}개 기준: ${!enabled ? '원래 토글이 꺼져 있어' : isDue(interval, turn) ? '주기 조건 충족' : '이번 차례 제외'}\n생성 종류 조건도 함께 적용돼.`;
        input.addEventListener('change', () => {
            // Resolve again so a stale DOM element cannot edit a prior preset.
            const current = manager.getPromptById(identifier);
            if (current !== prompt) return;
            setIntervalForPrompt(current, input.value);
            const editor = document.getElementById(fieldId(manager));
            const saveButton = document.getElementById(`${prefix}prompt_manager_popup_entry_form_save`);
            if (editor && saveButton?.dataset.pmPrompt === identifier) editor.value = input.value;
            try {
                Promise.resolve(manager.saveServiceSettings()).catch(error => {
                    console.error('[Prompt Injector] Save failed', error);
                    globalThis.toastr?.error('삽입 빈도를 저장하지 못했어. 연결 상태를 확인해 줘.', '프롬프트 인젝터');
                });
                manager.renderDebounced();
            } catch (error) {
                console.error('[Prompt Injector] Save failed', error);
                globalThis.toastr?.error('삽입 빈도를 저장하지 못했어.', '프롬프트 인젝터');
            }
        });
        wrapper.append(label, input);
        // Stay inside the existing name cell: no extra grid column or changed
        // ordering/toggle/delete controls, including on narrow mobile screens.
        nameCell.append(wrapper);
    }
}

export function installUIHooks(prototype, getChat) {
    if (prototype[INSTALLED]) return false;
    for (const method of ['loadPromptIntoEditForm', 'updatePromptWithPromptEditForm', 'renderPromptManagerListItems', 'clearEditForm']) {
        if (typeof prototype[method] !== 'function') throw new Error(`Prompt Manager method missing: ${method}`);
    }
    const load = prototype.loadPromptIntoEditForm;
    const update = prototype.updatePromptWithPromptEditForm;
    const render = prototype.renderPromptManagerListItems;
    const clear = prototype.clearEditForm;
    prototype.loadPromptIntoEditForm = function (prompt, ...args) {
        const result = load.call(this, prompt, ...args);
        mountEditor(this, prompt);
        return result;
    };
    prototype.updatePromptWithPromptEditForm = function (prompt, ...args) {
        const result = update.call(this, prompt, ...args);
        const input = document.getElementById(fieldId(this));
        if (input && !input.disabled && !prompt.marker) setIntervalForPrompt(prompt, input.value);
        return result;
    };
    prototype.clearEditForm = function (...args) {
        const result = clear.apply(this, args);
        document.getElementById(`${fieldId(this)}_block`)?.remove();
        return result;
    };
    prototype.renderPromptManagerListItems = async function (...args) {
        const result = await render.apply(this, args);
        decorateList(this, getChat);
        return result;
    };
    Object.defineProperty(prototype, INSTALLED, { value: true });
    return true;
}
