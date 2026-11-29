'use strict';

let accountQuestionFlow = null;

function syncAccountQuestionView() {
    const stage = accountQuestionFlow?.stage;
    const page = accountEl('account-page');
    const open = Boolean(stage);
    page.classList.toggle('account-question-open', open);
    if (open) page.classList.remove('account-resolving');
    page.querySelector('.page-header h2').textContent = {
        answer:'密保问题', setup:'设置密保问题', recovery:'验证原账号'
    }[stage] || '账号登录';
    accountEl('account-signed-in').hidden = !accountProfile || open;
    accountEl('account-login-form').hidden = open || Boolean(accountProfile);
    accountEl('account-question-form').hidden = stage !== 'setup' && stage !== 'answer';
    accountEl('account-question-recovery-form').hidden = stage !== 'recovery';
}

function closeAccountQuestion() {
    accountQuestionFlow = null;
    accountEl('account-question-form').reset();
    accountEl('account-question-recovery-form').reset();
    accountEl('account-status').textContent = '';
    syncAccountQuestionView();
}

async function startAccountQuestion(name, wcaId, destination = {page:'account'}, proofSession = null) {
    const identity = { name:name.trim(), wcaId:wcaId.trim().toUpperCase() };
    if (!identity.name || !/^\d{4}[A-Z]{4}\d{2}$/.test(identity.wcaId)) throw new Error('请输入姓名和有效的 WCA ID。');
    const result = await accountRequest('question_start', identity, {proofToken:proofSession?.access_token});
    if (result.stage === 'wca' && !proofSession) {
        try {
            await beginWcaSignIn(identity.name, identity.wcaId, {...destination,setupSecurityQuestion:true});
        } catch (error) {
            if (error.accountCode === 'wca_unconfigured') throw new Error('首次注册需要验证 WCA 账号归属。网站的 WCA 授权配置完成后即可注册。');
            throw error;
        }
        return;
    }
    if (!['setup','answer'].includes(result.stage)) throw new Error('暂时无法读取密保，请稍后重试。');
    const setup = result.stage === 'setup';
    const requiresRecovery = setup && result.requiresRecovery;
    const form = accountEl('account-question-form');
    const recoveryForm = accountEl('account-question-recovery-form');
    const { question, answer } = form.elements;
    form.reset();
    recoveryForm.reset();
    question.readOnly = !setup;
    question.value = setup ? '' : result.question;
    answer.minLength = setup ? 8 : 1;
    answer.autocomplete = setup ? 'new-password' : 'current-password';
    accountEl('account-question-label').textContent = setup ? '输入问题' : '密保问题';
    accountEl('account-answer-label').textContent = setup ? '设置答案' : '答案';
    accountEl('account-question-help').hidden = !setup;
    form.querySelector('button[type=submit]').textContent = setup ? '保存并登录' : '登录';
    accountQuestionFlow = { ...identity, stage:requiresRecovery ? 'recovery' : result.stage, destination, proofSession };
    if (!accountEl('account-page').classList.contains('active')) navigateTo('account-page',true);
    syncAccountQuestionView();
    accountEl('account-status').textContent = '';
    (requiresRecovery ? recoveryForm.elements.code : setup ? question : answer).focus();
}

function continueAccountQuestionRecovery(event) {
    event.preventDefault();
    const flow = accountQuestionFlow;
    if (flow?.stage !== 'recovery') return;
    const input = event.currentTarget.elements.code;
    const code = input.value.replace(/[\s-]/g,'').toUpperCase();
    if (!/^[0-9A-F]{20}$/.test(code)) {
        accountEl('account-status').textContent = '请输入站点管理员提供的迁移码。';
        input.focus();
        return;
    }
    flow.recoveryCode = code;
    flow.stage = 'setup';
    input.value = '';
    accountEl('account-status').textContent = '';
    syncAccountQuestionView();
    accountEl('account-question-form').elements.question.focus();
}

async function submitAccountQuestion(event) {
    event.preventDefault();
    const form = event.currentTarget, flow = accountQuestionFlow;
    const button = form.querySelector('button[type=submit]');
    if (!flow || button.disabled) return;
    const {question,answer} = form.elements;
    const status = accountEl('account-status');
    const setup = flow.stage === 'setup';
    button.disabled = true;
    form.querySelector('button[type=button]').disabled = true;
    status.textContent = setup ? '正在保存密保问题…' : '正在登录…';
    try {
        const result = await accountRequest(setup ? 'question_setup' : 'question_login', {
            name:flow.name, wcaId:flow.wcaId, answer:answer.value,
            ...(setup ? {question:question.value,recoveryCode:flow.recoveryCode} : {})
        }, {proofToken:flow.proofSession?.access_token});
        if (!result.session && flow.proofSession) await applyAccountSession(flow.proofSession);
        closeAccountQuestion();
        if (setup && flow.destination.page === 'account') status.textContent = '密保问题已设置。';
        await continueAccountSignIn(flow.destination);
    } catch (error) {
        status.textContent = accountError(error);
        if (error.accountCode === 'question_proof_invalid' && flow.recoveryCode) {
            delete flow.recoveryCode;
            flow.stage = 'recovery';
            syncAccountQuestionView();
            accountEl('account-question-recovery-form').elements.code.focus();
        } else {
            answer.value = '';
            answer.focus();
        }
    } finally {
        button.disabled = false;
        form.querySelector('button[type=button]').disabled = false;
    }
}
