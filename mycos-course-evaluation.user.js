// ==UserScript==
// @name         山东交通学院期末评价助手
// @namespace    https://jpv2-2.mycospxk.com/
// @version      1.2.0
// @description  显示逐题填写进度，可选自动提交并继续评价下一位教师或下一门课程。
// @icon         https://raw.githubusercontent.com/cao-gift/sdjtu-final-evaluation-assistant/main/sdjtu-icon.png
// @match        https://jpv2-2.mycospxk.com/wx/ver4.8.0/index.html*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const selectors = {
    course: '[class*="TaskListFinal_item-"]',
    courseListTitle: '[class*="TaskListFinal_right-"] > p',
    courseTitle: '[class*="TaskMainContent_course_name_inner-"]',
    form: '[class*="index_answer-"]',
    question: '[class*="index_subjectItem-"]',
    title: '[class*="_title-"]',
    submit: '[class*="index_submit-"]',
    teachers: '[class*="TaskMainContent_subTab-"]',
    activeTeacher: '[class*="TaskMainContent_active-"]',
    completedTeacher: '[class*="TaskMainContent_complete_icon-"]',
    dialog: '.am-modal-wrap, .ant-modal-wrap, [role="dialog"], [aria-modal="true"]',
    reason: 'textarea[placeholder="请填写原因"]',
    submissionNotice: '[class*="index_ConfirmText-"]',
    completion: '[class*="TaskComplete_task_complete-"]',
    success: '[class*="TaskMainContent_success_msg-"]',
    next: '[class*="TaskMainContent_next_btn-"]',
  };
  const agree = '同意';
  const stronglyAgree = '非常同意';
  const preferencesKey = 'mycos-review-assistant:auto';
  const openedReasons = new WeakSet();
  const clickedControls = new WeakSet();
  let refreshTimer;
  let stepTimer;
  let openTimer;
  let openingCourse = '';
  let courseMessage = '';
  let run;
  let autoSubmit = false;
  let autoMessage = '';
  let autoAction;
  let autoTimer;
  let lastSubmission;
  let automatic = readAutomatic();

  function readAutomatic() {
    try {
      return sessionStorage.getItem(preferencesKey) !== 'off';
    } catch {
      return true;
    }
  }

  const panel = document.createElement('section');
  panel.id = 'mycos-review-assistant';
  if (document.getElementById(panel.id)) return;

  panel.setAttribute('aria-label', '山东交通学院期末评价助手');
  panel.hidden = true;
  panel.innerHTML = `
    <style>
      #mycos-review-assistant {
        position: fixed; z-index: 2147483647; right: 10px; bottom: 12px;
        width: min(308px, calc(100vw - 20px)); box-sizing: border-box;
        padding: 12px; border: 1px solid #cdd8eb; border-radius: 12px;
        background: #fff; color: #17233b; box-shadow: 0 4px 18px #17345926;
        font: 13px/1.5 system-ui, sans-serif;
      }
      #mycos-review-assistant[data-page="answer"] { bottom: 64px; }
      #mycos-review-assistant [hidden] { display: none !important; }
      #mycos-review-assistant [data-heading] { margin: 0 0 4px; font-size: 15px; font-weight: 650; }
      #mycos-review-assistant [data-context] { color: #395475; overflow-wrap: anywhere; }
      #mycos-review-assistant [role="status"] { margin: 5px 0 8px; }
      #mycos-review-assistant [data-controls] { display: flex; flex-wrap: wrap; gap: 7px; }
      #mycos-review-assistant [data-auto] { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
      #mycos-review-assistant button {
        min-height: 34px; padding: 4px 12px; border: 1px solid #adbfda; border-radius: 7px;
        font: inherit; background: #fff; color: #244471; cursor: pointer;
      }
      #mycos-review-assistant [data-action="start"],
      #mycos-review-assistant [data-action="fill"],
      #mycos-review-assistant [data-action="next"] {
        background: #2858ba; border-color: #2858ba; color: #fff; font-weight: 600;
      }
      #mycos-review-assistant button:disabled { opacity: .55; cursor: default; }
      #mycos-review-assistant progress { display: block; width: 100%; accent-color: #2858ba; }
      #mycos-review-assistant details { margin-top: 8px; }
      #mycos-review-assistant summary { cursor: pointer; }
      #mycos-review-assistant textarea {
        width: 100%; box-sizing: border-box; margin-top: 4px; padding: 5px;
        border: 1px solid #adbfda; border-radius: 6px; font: inherit;
      }
    </style>
    <div data-heading>山东交通学院期末评价助手</div>
    <div data-context></div>
    <div role="status"></div>
    <progress aria-label="当前问卷已处理题数" hidden></progress>
    <div data-controls>
      <button type="button" data-action="start">开始评价</button>
      <button type="button" data-action="fill">填当前问卷</button>
      <button type="button" data-action="pause">暂停填写</button>
      <button type="button" data-action="next">下一位教师</button>
    </div>
    <label data-auto><input type="checkbox" data-action="auto-submit" autocomplete="off"> 自动提交并继续</label>
    <details>
      <summary>高分原因预填</summary>
      <textarea aria-label="高分原因预填" rows="2" maxlength="300"
        placeholder="按实际情况填写，弹窗出现后可带入"></textarea>
    </details>
  `;
  document.body.append(panel);

  const startButton = panel.querySelector('[data-action="start"]');
  const fillButton = panel.querySelector('[data-action="fill"]');
  const pauseButton = panel.querySelector('[data-action="pause"]');
  const nextButton = panel.querySelector('[data-action="next"]');
  const autoToggle = panel.querySelector('[data-action="auto-submit"]');
  const autoOption = autoToggle.closest('label');
  const context = panel.querySelector('[data-context]');
  const progress = panel.querySelector('progress');
  const reasonInput = panel.querySelector('textarea');
  const reasonSettings = panel.querySelector('details');
  const status = panel.querySelector('[role="status"]');
  autoToggle.checked = false;

  function setAutomatic(enabled) {
    automatic = enabled;
    try {
      sessionStorage.setItem(preferencesKey, automatic ? 'on' : 'off');
    } catch {
      // 仍可在当前页面切换。
    }
  }

  startButton.addEventListener('click', openCourse);
  fillButton.addEventListener('click', () => {
    if (automatic && run && run.position === run.questions.length) run = undefined;
    autoMessage = '';
    setAutomatic(true);
    refresh();
  });
  pauseButton.addEventListener('click', () => {
    setAutomatic(false);
    refresh();
  });
  nextButton.addEventListener('click', () => {
    nativeNext()?.click();
  });
  autoToggle.addEventListener('change', () => {
    autoSubmit = autoToggle.checked;
    autoMessage = '';
    clearAutoAction();
    refresh();
  });
  document.addEventListener('click', watchSiteClick, true);
  reasonInput.addEventListener('input', scheduleRefresh);

  const observer = new MutationObserver(records => {
    if (records.some(record => !panel.contains(record.target))) scheduleRefresh();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'disabled', 'aria-hidden', 'aria-disabled', 'aria-busy'],
  });
  document.addEventListener('change', event => {
    if (!panel.contains(event.target)) scheduleRefresh();
  }, true);
  window.addEventListener('hashchange', scheduleRefresh);
  refresh();

  function scheduleRefresh() {
    if (refreshTimer !== undefined) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      refresh();
    }, 60);
  }

  function queueStep() {
    if (stepTimer !== undefined) return;
    stepTimer = setTimeout(() => {
      stepTimer = undefined;
      refresh(true);
    }, 110);
  }

  function stopSteps() {
    clearTimeout(stepTimer);
    stepTimer = undefined;
  }

  function isVisible(element) {
    return element && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible'
      && !element.closest('[hidden], [aria-hidden="true"]');
  }

  function isEditable(element) {
    return !element.matches(':disabled, [readonly], [aria-disabled="true"]');
  }

  function isEnabledButton(element) {
    return isVisible(element) && isEditable(element) && !element.closest(
      '.ant-btn-disabled, .ant-btn-loading, .am-button-disabled, [aria-busy="true"], [aria-disabled="true"]'
    );
  }

  function setStatus(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  function visibleElement(selector) {
    return Array.from(document.querySelectorAll(selector)).find(isVisible);
  }

  function firstPendingCourse() {
    return Array.from(document.querySelectorAll(selectors.course)).find(card => {
      if (!isVisible(card) || card.closest('.am-tabs-pane-wrap-inactive')) return false;
      const heading = card.querySelector(selectors.courseListTitle);
      return heading && Array.from(heading.children).some(child => child.textContent.trim() === '进行中');
    });
  }

  function openCourse() {
    if (openingCourse) return;
    if (visibleElement(selectors.dialog)) {
      courseMessage = '请先关闭网页弹窗，再点「开始评价」。';
      refresh();
      return;
    }
    const course = firstPendingCourse();
    if (!course) {
      courseMessage = '请切到「未完成」，等课程列表显示「进行中」后再试。';
      refresh();
      return;
    }

    setAutomatic(true);
    autoMessage = '';
    const heading = course.querySelector(selectors.courseListTitle);
    openingCourse = heading.firstElementChild?.textContent.trim() || '课程';
    courseMessage = '';
    openTimer = setTimeout(() => {
      openingCourse = '';
      courseMessage = '课程尚未打开，请查看页面提示，或点课程名称手动进入。';
      refresh();
    }, 4500);
    refresh();
    course.click();
  }

  function refresh(advance = false) {
    const hash = location.hash;
    const answering = /^#\/my-task\/answer-final-evaluate(?:[/?]|$)/i.test(hash);
    const listing = /^#\/my-task\/details\/(?:evaltocourse\/)?status=[^/]*&typeCode=Final(?:[&/?]|$)/i.test(hash);
    panel.hidden = !answering && !listing;
    panel.dataset.page = answering ? 'answer' : 'list';
    startButton.hidden = !listing;
    fillButton.hidden = !answering;
    pauseButton.hidden = !answering || !automatic;
    reasonSettings.hidden = !answering;
    autoOption.hidden = !answering && !listing;

    if (!answering) {
      stopSteps();
      clearAutoAction();
      run = undefined;
      if (/^#\/middle-page\//i.test(hash)) lastSubmission = undefined;
      progress.hidden = true;
      nextButton.hidden = true;
      if (listing) {
        context.textContent = '我的问卷 · 未完成';
        startButton.disabled = Boolean(openingCourse);
        setStatus(openingCourse ? `正在打开「${openingCourse}」…`
          : courseMessage || '点击「开始评价」，打开第一门进行中的课程。');
      }
      return;
    }

    if (openingCourse) {
      clearTimeout(openTimer);
      openingCourse = '';
    }
    courseMessage = '';
    const view = showQuestionnaire(advance);
    runAutoSubmit(view);
  }

  function showQuestionnaire(advance) {
    const { current, index, description } = teacherProgress();
    const course = visibleElement(selectors.courseTitle)?.textContent.trim();
    const label = [course, description].filter(Boolean).join(' · ');
    if (context.textContent !== label) context.textContent = label;

    const form = visibleElement(selectors.form);
    if (run && (run.form !== form || run.teacher !== current)) run = undefined;
    const submit = form?.querySelector(selectors.submit);
    const readOnly = Boolean(submit && /^(已提交|已结束|已忽略|未开始)$/.test(submit.textContent.trim()));
    const questions = form && !readOnly
      ? Array.from(form.querySelectorAll(selectors.question)).filter(isVisible) : [];
    const reason = visibleElement(selectors.reason);
    const next = nativeNext();
    const notice = visibleElement(selectors.submissionNotice);
    const completion = visibleElement(selectors.completion);
    nextButton.hidden = !next;
    if (next) nextButton.textContent = next.textContent.trim();
    const dialogOpen = reason || next || notice || completion || visibleElement(selectors.dialog);
    const view = { submit, questions, reason, next, notice, completion, dialogOpen };
    fillButton.disabled = Boolean(dialogOpen || !questions.length);
    fillButton.textContent = automatic ? '填当前问卷' : '继续填写';

    if (fillButton.disabled || !automatic) {
      stopSteps();
      showProgress();
      if (completion) setStatus('评价完成。');
      else if (reason) setStatus(automatic ? handleReason(reason) : '已暂停，请在网页弹窗填写原因。');
      else if (next) setStatus('提交成功。点击下一步继续评价。');
      else if (dialogOpen) setStatus('请先处理网页弹窗。');
      else if (readOnly) setStatus('当前问卷不可填写，可切换到待评教师。');
      else if (!questions.length) setStatus('正在等候问卷加载…');
      else setStatus('已暂停。点击「继续填写」可接着填写。');
      return view;
    }

    run ??= {
      form, teacher: current, key: JSON.stringify([course, index, current?.textContent.trim()]),
      questions: [], seen: new WeakSet(), position: 0,
      ratings: 0, suggestions: 0, review: 0, ratingIndex: 0,
    };
    for (const question of questions) {
      if (run.seen.has(question)) continue;
      run.seen.add(question);
      run.questions.push(question);
    }

    if (advance && run.position < run.questions.length) {
      const question = run.questions[run.position++];
      if (isVisible(question) && form.contains(question)) fillQuestion(question, run);
    }
    showProgress();

    if (run.position < run.questions.length) {
      setStatus(`正在填写第 ${run.position + 1}/${run.questions.length} 题…`);
      queueStep();
      return view;
    }

    const results = [`已选 ${run.ratings} 项`, `建议 ${run.suggestions} 项`];
    if (run.review) results.push(`需检查 ${run.review} 项`);
    setStatus(`填写完成 · ${results.join(' · ')}。请核对后提交。`);
    return view;
  }

  function showProgress() {
    progress.hidden = !run;
    if (run) {
      progress.max = run.questions.length;
      progress.value = run.position;
    }
  }

  function nativeNext() {
    const next = visibleElement(selectors.next);
    if (next && /^下一(位教师|门课程)$/.test(next.textContent.trim())) return next;
    return undefined;
  }

  function buttonText(button) {
    return button.textContent.replace(/\s+/g, '');
  }

  function findConfirm(dialog) {
    return Array.from(dialog?.querySelectorAll('button, [role="button"], .am-modal-button') || [])
      .find(control => isVisible(control) && /^确定(?:[（(]\d+(?:\.\d+)?秒?s?[）)])?$/.test(buttonText(control)));
  }

  function watchSiteClick(event) {
    if (!autoSubmit || !(event.target instanceof Element) || panel.contains(event.target)) return;
    const control = event.target.closest('button, [role="button"], .am-modal-button');
    if (!control) return;
    const dialog = control.closest(`${selectors.submissionNotice}, ${selectors.dialog}`);
    if (dialog && buttonText(control) === '取消') {
      stopAutoSubmit('已取消本次提交，自动提交已关闭。');
    } else if (run && control.matches(selectors.submit)) {
      markSubmission();
    } else if (run && dialog && buttonText(control) === '确定'
      && (dialog.matches(selectors.submissionNotice) || dialog.querySelector(selectors.reason))) {
      if (dialog.matches(selectors.submissionNotice)) clickedControls.add(control);
      markSubmission();
    }
  }

  function stopAutoSubmit(message) {
    autoSubmit = false;
    autoToggle.checked = false;
    autoMessage = message;
    clearAutoAction();
    setStatus(message);
  }

  function clearAutoAction() {
    clearTimeout(autoTimer);
    autoTimer = undefined;
    autoAction = undefined;
  }

  function waitForAutoAction(action) {
    if (autoAction?.target !== action.target || autoAction?.kind !== action.kind) {
      clearAutoAction();
      autoAction = { ...action, readyAt: Date.now() + action.delay };
    }
    const remaining = autoAction.readyAt - Date.now();
    if (remaining > 0) {
      if (action.message) setStatus(action.message);
      if (autoTimer === undefined) {
        autoTimer = setTimeout(() => {
          autoTimer = undefined;
          refresh();
        }, remaining);
      }
      return;
    }

    clearAutoAction();
    action.click();
  }

  function runAutoSubmit(view) {
    if (autoMessage) setStatus(autoMessage);
    if (!autoSubmit || !automatic) {
      clearAutoAction();
      return;
    }
    if (view.completion) {
      stopAutoSubmit('评价完成，自动提交已结束。');
      return;
    }
    const action = nextAutoAction(view);
    if (action) waitForAutoAction(action);
    else clearAutoAction();
  }

  function nextAutoAction({ submit, questions, reason, next, notice, dialogOpen }) {
    if (next && visibleElement(selectors.success)?.textContent.trim() === '提交成功'
        && isEnabledButton(next) && !clickedControls.has(next)) {
      return {
        target: next, kind: 'next', delay: 700, message: `提交成功，即将进入「${buttonText(next)}」。`,
        click: () => {
          clickedControls.add(next);
          next.click();
          scheduleRefresh();
        },
      };
    }
    if (notice && notice.querySelector('p')?.textContent.trim() === '提交说明') {
      const confirm = findConfirm(notice);
      if (confirm && buttonText(confirm) === '确定' && isEnabledButton(confirm) && !clickedControls.has(confirm)) {
        return submitAction(confirm, 'confirm', 400, '网页倒计时已结束，即将确认提交。');
      }
      setStatus(clickedControls.has(confirm) ? '已点击确定，等待提交结果…' : '等待网页提交倒计时结束…');
      return undefined;
    }
    if (reason) {
      const dialog = reason.closest(selectors.dialog);
      const confirm = findConfirm(dialog);
      const preset = reasonInput.value.trim();
      if (preset && reason.value.trim() === preset && reasonFits(reason, preset)
          && isEnabledButton(confirm) && buttonText(confirm) === '确定' && !clickedControls.has(confirm)) {
        return submitAction(confirm, 'reason', 450, '已带入高分原因，即将确认。');
      }
      setStatus('请核对高分原因，并在网页弹窗中确认。');
      return undefined;
    }
    if (dialogOpen) return undefined;
    if (!run || run.position < run.questions.length || !questions.length) return undefined;

    if (lastSubmission?.key === run.key) {
      const elapsed = Date.now() - lastSubmission.at;
      if (elapsed >= 20000) stopAutoSubmit('未收到提交结果，自动提交已关闭。请查看网页提示。');
      else return {
        target: run.form, kind: 'result', delay: 20000 - elapsed, message: '正在等待网页返回提交结果…',
        click: () => stopAutoSubmit('未收到提交结果，自动提交已关闭。请查看网页提示。'),
      };
      return undefined;
    }
    if (!canAutoSubmit(questions)) {
      setStatus('有题目需要检查或补填，等待你处理。');
      return undefined;
    }
    if (isEnabledButton(submit) && /^(提交|下一页|下一位.+)$/.test(buttonText(submit))) {
      return submitAction(submit, 'submit', 800, '本页填写完成，即将点击网页提交按钮。');
    }
    return undefined;
  }

  function submitAction(control, kind, delay, message) {
    return {
      target: control, kind, delay, message,
      click: () => {
        clickedControls.add(control);
        markSubmission();
        control.click();
        scheduleRefresh();
      },
    };
  }

  function markSubmission() {
    if (run) lastSubmission = { key: run.key, at: Date.now() };
  }

  function canAutoSubmit(questions) {
    let foundAnswer = false;
    for (const question of questions) {
      for (const radios of radioGroups(question)) {
        if (!radios.some(isEditable)) continue;
        const checked = radios.find(radio => radio.checked);
        if (!checked) return false;
        const allowed = radios.some(radio => [agree, stronglyAgree].includes(rateText(radio)));
        if (allowed && ![agree, stronglyAgree].includes(rateText(checked))) return false;
        foundAnswer = true;
      }

      const inputs = Array.from(question.querySelectorAll(
        'input:not([type="hidden"], [type="radio"], [type="button"]), textarea, select'
      )).filter(field => isVisible(field.closest('label') || field) && isEditable(field));
      const boxes = inputs.filter(field => field.type === 'checkbox');
      const fields = inputs.filter(field => field.type !== 'checkbox');
      if (boxes.length && !boxes.some(box => box.checked)) return false;
      if (fields.some(field => !field.value.trim())) return false;
      if (question.querySelector('[role="slider"], input[type="range"], [contenteditable="true"]')) return false;
      if (boxes.length || fields.length) foundAnswer = true;
    }
    return foundAnswer;
  }

  function teacherProgress() {
    const list = document.querySelector(selectors.teachers);
    if (!list) return {};
    const entries = Array.from(list.children).filter(isVisible);
    const current = entries.find(entry => entry.matches(selectors.activeTeacher)
      || entry.querySelector(selectors.activeTeacher));
    const name = current?.textContent.trim();
    const teachers = entries.filter(entry => {
      const text = entry.textContent.trim();
      return text && text !== '课程题' && !text.startsWith('助教-');
    });
    const pending = teachers.filter(entry => !entry.querySelector(selectors.completedTeacher)).length;
    const description = [name && `当前 ${name}`, teachers.length && `待评教师 ${pending}/${teachers.length}`]
      .filter(Boolean).join(' · ');
    return { current, index: entries.indexOf(current), description };
  }

  function rateText(radio) {
    const label = radio.labels?.[0] || radio.closest('label');
    return (label?.textContent || radio.getAttribute('aria-label') || '')
      .normalize('NFKC')
      .replace(/\s+/g, '')
      .replace(/^(?:[A-Z]|\d+)[.、:)]/i, '')
      .replace(/(?:\(\d+(?:\.\d+)?分\)|\d+(?:\.\d+)?分)$/, '');
  }

  function radioGroups(question) {
    const groups = new Map();
    for (const radio of question.querySelectorAll('input[type="radio"]')) {
      if (!isVisible(radio.closest('label') || radio)) continue;
      const key = radio.closest('.ant-radio-group, .am-radio-group, [role="radiogroup"]')
        || radio.name || question;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(radio);
    }
    return groups.values();
  }

  function fillQuestion(question, counts) {
    for (const radios of radioGroups(question)) {
      const allowed = radios.filter(radio => [agree, stronglyAgree].includes(rateText(radio)));
      if (!allowed.length) {
        if (!radios.some(radio => radio.checked) && radios.some(isEditable)) counts.review++;
        continue;
      }
      const preferred = counts.ratingIndex++ % 2 === 0 ? agree : stronglyAgree;
      if (!radios.some(radio => radio.checked)) {
        const available = allowed.filter(isEditable);
        const choice = available.find(radio => rateText(radio) === preferred) || available[0];
        choice?.click();
      }
      if (allowed.some(radio => radio.checked)) counts.ratings++;
      else if (radios.some(isEditable)) counts.review++;
    }

    const title = question.querySelector(selectors.title)?.textContent || '';
    const isSuggestion = /建议|意见|改进|有待改善|不足|想对.{0,12}说/.test(title);
    const isReason = /原因|理由|为什么/.test(title);
    const fields = question.querySelectorAll('textarea, input[type="text"]');
    for (const field of fields) {
      if (!isVisible(field) || !isEditable(field)) continue;
      if (isSuggestion && !isReason && field.placeholder !== '请输入填空项内容') {
        if (!field.value.trim()) setFieldValue(field, '无');
        if (field.value.trim()) counts.suggestions++;
        else counts.review++;
      } else if (!field.value.trim()) {
        counts.review++;
      }
    }

    const checkboxes = Array.from(question.querySelectorAll('input[type="checkbox"]'));
    if (checkboxes.some(box => isVisible(box.closest('label') || box) && isEditable(box))
        && !checkboxes.some(box => box.checked)) counts.review++;
  }

  function setFieldValue(field, value) {
    const prototype = field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function handleReason(field) {
    const prompt = reasonPrompt(field);
    if (!asksForHighScoreReason(prompt)) return '请按页面提示填写评价原因。';
    if (field.value.trim()) return '请核对原因后在弹窗确认。';

    const value = reasonInput.value.trim();
    const { minimum, maximum } = reasonLimits(field, prompt);
    if (!openedReasons.has(field)) {
      openedReasons.add(field);
      if (!value || value.length < minimum || value.length > maximum) field.focus();
    }
    if (!value) return '页面要求填写高分原因，请按实际情况填写。';
    if (value.length < minimum) return `高分原因至少需要 ${minimum} 字。`;
    if (value.length > maximum) return `高分原因最多 ${maximum} 字。`;

    setFieldValue(field, value);
    return '已带入高分原因，请核对后在弹窗确认。';
  }

  function reasonPrompt(field) {
    const dialog = field.closest('.am-modal, .ant-modal, [role="dialog"]')
      || field.closest(selectors.dialog);
    return dialog?.textContent || '';
  }

  function reasonLimits(field, prompt) {
    return {
      minimum: Number(prompt.match(/(?:大于等于|不少于|至少)\s*(\d+)\s*(?:个)?字/)?.[1] || 1),
      maximum: field.maxLength > 0 ? field.maxLength : Infinity,
    };
  }

  function reasonFits(field, value) {
    const prompt = reasonPrompt(field);
    if (!asksForHighScoreReason(prompt)) return false;
    const { minimum, maximum } = reasonLimits(field, prompt);
    return value.length >= minimum && value.length <= maximum;
  }

  function asksForHighScoreReason(prompt) {
    return /评价较\s*高|评价.{0,10}偏高|为什么.{0,15}评价高|高分原因/.test(prompt)
      && !/评价较\s*低|评价为.{0,5}不合格/.test(prompt);
  }
})();

