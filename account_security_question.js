'use strict';

let accountQuestionFlow = null;

function syncAccountQuestionView() {
    const stage = accountQuestionFlow?.stage;
    const page = accountEl('account-page');
    const open = Boolean(stage);
    page.classList.toggle('account-question-open', open);
    if (open) page.classList.remove('account-resolving');
    page.querySelector('.page-header h2').textContent = {
        answer:'密保问题', setup:'设置密保问题', legacy_password:'验证原账号'
    }[stage] || '账号登录';
    accountEl('account-signed-in').hidden = !accountProfile || open;
    accountEl('account-login-form').hidden = open || Boolean(accountProfile);
    accountEl('account-question-form').hidden = stage !== 'setup' && stage !== 'answer';
    accountEl('account-legacy-password-form').hidden = stage !== 'legacy_password';
}

function closeAccountQuestion() {
    accountQuestionFlow = null;
    accountEl('account-question-form').reset();
    accountEl('account-legacy-password-form').reset();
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
    if (!['setup','answer','legacy_password'].includes(result.stage)) throw new Error('暂时无法读取密保，请稍后重试。');
    showAccountQuestionForm({ ...identity, stage:result.stage, destination, proofSession }, result.question);
}

function showAccountQuestionForm(flow, questionText) {
    const setup = flow.stage === 'setup';
    const form = accountEl('account-question-form');
    const legacyForm = accountEl('account-legacy-password-form');
    const { question, answer } = form.elements;
    form.reset();
    legacyForm.reset();
    question.readOnly = !setup;
    question.value = setup ? '' : questionText || '';
    answer.minLength = setup ? 8 : 1;
    answer.autocomplete = setup ? 'new-password' : 'current-password';
    accountEl('account-question-label').textContent = setup ? '输入问题' : '密保问题';
    accountEl('account-answer-label').textContent = setup ? '设置答案' : '答案';
    accountEl('account-question-help').hidden = !setup;
    form.querySelector('button[type=submit]').textContent = setup ? '保存并登录' : '登录';
    accountQuestionFlow = flow;
    if (!accountEl('account-page').classList.contains('active')) navigateTo('account-page',true);
    syncAccountQuestionView();
    accountEl('account-status').textContent = '';
    const field = flow.stage === 'legacy_password' ? legacyForm.elements.password : setup ? question : answer;
    field.focus();
}

async function submitLegacyAccountPassword(event) {
    event.preventDefault();
    const form = event.currentTarget, flow = accountQuestionFlow;
    const submit = form.querySelector('button[type=submit]');
    if (flow?.stage !== 'legacy_password' || submit.disabled) return;
    const password = form.elements.password;
    const status = accountEl('account-status');
    submit.disabled = true;
    status.textContent = '正在验证原账号…';
    try {
        const result = await accountRequest('question_prove_legacy', {
            name:flow.name, wcaId:flow.wcaId, password:password.value
        }, {deferSession:true});
        if (accountQuestionFlow !== flow) return;
        if (!result.session) throw new Error('暂时无法验证原账号，请稍后重试。');
        showAccountQuestionForm({...flow, stage:'setup', proofSession:result.session});
    } catch (error) {
        if (accountQuestionFlow !== flow) return;
        status.textContent = accountError(error);
        password.focus();
    } finally {
        password.value = '';
        submit.disabled = false;
    }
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
            ...(setup ? {question:question.value} : {})
        }, {proofToken:flow.proofSession?.access_token});
        if (!result.session && flow.proofSession) await applyAccountSession(flow.proofSession);
        closeAccountQuestion();
        if (setup && flow.destination.page === 'account') status.textContent = '密保问题已设置。';
        await continueAccountSignIn(flow.destination);
    } catch (error) {
        status.textContent = accountError(error);
        answer.value = '';
        answer.focus();
    } finally {
        button.disabled = false;
        form.querySelector('button[type=button]').disabled = false;
    }
}
