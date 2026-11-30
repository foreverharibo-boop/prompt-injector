import { PromptManager } from '../../../PromptManager.js';
import { promptManager } from '../../../openai.js';
import { installScheduleHooks } from './schedule.js';
import { decorateList, installUIHooks } from './ui.js';

try {
    const getChat = () => SillyTavern.getContext().chat;
    // Guard before making any change when a future ST release changes its API.
    for (const name of ['shouldTrigger', 'preparePrompt', 'getPromptById', 'loadPromptIntoEditForm', 'updatePromptWithPromptEditForm', 'renderPromptManagerListItems', 'clearEditForm', 'showPopup', 'hidePopup']) {
        if (typeof PromptManager.prototype[name] !== 'function') throw new Error(`Unsupported Prompt Manager: ${name}`);
    }
    installScheduleHooks(PromptManager.prototype, getChat);
    installUIHooks(PromptManager.prototype, getChat);
    const refresh = () => {
        if (promptManager?.listElement) decorateList(promptManager, getChat);
    };
    const { eventSource, eventTypes } = SillyTavern.getContext();
    for (const name of ['APP_READY', 'CHAT_CHANGED', 'MESSAGE_SENT', 'MESSAGE_DELETED', 'OAI_PRESET_CHANGED_AFTER']) {
        if (eventTypes[name]) eventSource.on(eventTypes[name], refresh);
    }
    refresh();
    console.info('[Prompt Injector] 0.1.2 loaded');
} catch (error) {
    console.error('[Prompt Injector] Initialization failed', error);
    globalThis.toastr?.error('실리 버전과 호환되지 않아 인젝터를 시작하지 못했어. 콘솔 오류를 확인해 줘.', '프롬프트 인젝터');
}
