// ==UserScript==
// @name         山东交通学院期末评价助手
// @namespace    https://jpv2-2.mycospxk.com/
// @version      1.0.1
// @description  在每位教师的问卷中填选同意或非常同意，并将空白建议填为无。
// @match        https://jpv2-2.mycospxk.com/wx/ver4.8.0/index.html*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const selectors = {
    form: '[class*="index_answer-"]',
    question: '[class*="index_subjectItem-"]',
    title: '[class*="_title-"]',
    submit: '[class*="index_submit-"]',
    teachers: '[class*="TaskMainContent_subTab-"]',
    activeTeacher: '[class*="TaskMainContent_active-"]',
    completedTeacher: '[class*="TaskMainContent_complete_icon-"]',
    dialog: '.am-modal-wrap, .ant-modal-wrap, [role="dialog"], [aria-modal="true"]',
    reason: 'textarea[placeholder="请填写原因"]',
  };
  const agree = '同意';
  const stronglyAgree = '非常同意';
  const preferencesKey = 'mycos-review-assistant:auto';
  const attemptedChoices = new WeakSet();
  const attemptedSuggestions = new WeakSet();
  const openedReasons = new WeakSet();
  let timer;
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
  panel.style.cssText = [
    'position:fixed', 'z-index:2147483647', 'right:8px', 'bottom:64px',
    'width:min(270px,calc(100vw - 16px))', 'box-sizing:border-box',
    'background:#fff', 'color:#17233b', 'border:1px solid #cdd6e7',
    'border-radius:8px', 'box-shadow:0 2px 12px #17233b26',
    'padding:8px 10px', 'font:13px/1.5 system-ui,sans-serif',
  ].join(';');
  panel.hidden = true;
  panel.innerHTML = `
    <details>
      <summary style="cursor:pointer;font-weight:600">山东交通学院期末评价助手</summary>
      <div style="display:flex;gap:10px;align-items:center;margin:6px 0">
        <button type="button" data-action="fill">填当前问卷</button>
        <label><input type="checkbox" data-action="automatic"> 自动填</label>
      </div>
      <label style="display:block">高分原因预填
        <textarea rows="2" maxlength="300" style="display:block;width:100%;box-sizing:border-box;"
          placeholder="按实际情况填写，弹窗出现后可带入"></textarea>
      </label>
    </details>
    <div role="status" style="margin-top:4px"></div>`;
  document.body.append(panel);

  const automaticToggle = panel.querySelector('[data-action="automatic"]');
  const fillButton = panel.querySelector('[data-action="fill"]');
  const reasonInput = panel.querySelector('textarea');
  const status = panel.querySelector('[role="status"]');

  automaticToggle.checked = automatic;
  automaticToggle.addEventListener('change', () => {
    automatic = automaticToggle.checked;
    try {
      sessionStorage.setItem(preferencesKey, automatic ? 'on' : 'off');
    } catch {
      // 仍可在当前页面切换。
    }
    refresh();
  });
  fillButton.addEventListener('click', () => refresh(true));
  reasonInput.addEventListener('input', scheduleRefresh);

  const observer = new MutationObserver(records => {
    if (records.some(record => !panel.contains(record.target))) scheduleRefresh();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'disabled', 'aria-hidden'],
  });
  document.addEventListener('change', event => {
    if (!panel.contains(event.target)) scheduleRefresh();
  }, true);
  window.addEventListener('hashchange', scheduleRefresh);
  refresh();

  function scheduleRefresh() {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      refresh();
    }, 100);
  }

  function isVisible(element) {
    return element && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible'
      && !element.closest('[hidden], [aria-hidden="true"]');
  }

  function isEditable(element) {
    return !element.matches(':disabled, [readonly], [aria-disabled="true"]');
  }

  function setStatus(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  function refresh(manual = false) {
    const answering = /^#\/my-task\/answer-final-evaluate(?:[/?]|$)/i.test(location.hash);
    panel.hidden = !answering;
    if (!answering) return;

    const progress = teacherProgress();
    const prefix = progress ? `${progress}。 ` : '';
    const reason = Array.from(document.querySelectorAll(selectors.reason)).find(isVisible);
    if (reason) {
      fillButton.disabled = true;
      setStatus(prefix + handleReason(reason));
      return;
    }

    const form = Array.from(document.querySelectorAll(selectors.form)).find(isVisible);
    const submit = form?.querySelector(selectors.submit);
    const ready = isVisible(submit) && isEditable(submit)
      && !submit.classList.contains('am-button-disabled')
      && !/^(已提交|已结束|已忽略|未开始)$/.test(submit.textContent.trim());
    const dialogOpen = Array.from(document.querySelectorAll(selectors.dialog)).some(isVisible);
    const questions = ready
      ? Array.from(form.querySelectorAll(selectors.question)).filter(isVisible)
      : [];
    fillButton.disabled = !questions.length || dialogOpen;

    if (dialogOpen) {
      setStatus(prefix + '请先处理页面弹窗。');
      return;
    }
    if (fillButton.disabled) {
      setStatus(prefix || '等候可填写的问卷。');
      return;
    }
    if (!automatic && !manual) {
      setStatus(prefix + '点击「填当前问卷」可填写本页。');
      return;
    }

    setStatus(prefix + fillQuestions(questions, manual));
  }

  function teacherProgress() {
    const list = document.querySelector(selectors.teachers);
    if (!list) return '';
    const entries = Array.from(list.children).filter(isVisible);
    const current = entries.find(entry => entry.matches(selectors.activeTeacher)
      || entry.querySelector(selectors.activeTeacher));
    const name = current?.textContent.trim();
    const teachers = entries.filter(entry => {
      const text = entry.textContent.trim();
      return text && text !== '课程题' && !text.startsWith('助教-');
    });
    const pending = teachers.filter(entry => !entry.querySelector(selectors.completedTeacher)).length;
    return [name && `当前 ${name}`, teachers.length && `待评教师 ${pending}/${teachers.length}`]
      .filter(Boolean).join(' · ');
  }

  function rateText(radio) {
    const label = radio.labels?.[0] || radio.closest('label');
    return (label?.textContent || radio.getAttribute('aria-label') || '')
      .normalize('NFKC')
      .replace(/\s+/g, '')
      .replace(/^(?:[A-Z]|\d+)[.、:)]/, '');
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

  function fillQuestions(questions, manual) {
    let ratings = 0;
    let suggestions = 0;
    let review = 0;
    let ratingIndex = 0;

    for (const question of questions) {
      for (const radios of radioGroups(question)) {
        const allowed = radios.filter(radio => [agree, stronglyAgree].includes(rateText(radio)));
        if (!allowed.length) {
          if (!radios.some(radio => radio.checked) && radios.some(isEditable)) review++;
          continue;
        }
        const preferred = ratingIndex++ % 2 === 0 ? agree : stronglyAgree;
        if (!radios.some(radio => radio.checked) && (manual || !attemptedChoices.has(radios[0]))) {
          const available = allowed.filter(isEditable);
          const choice = available.find(radio => rateText(radio) === preferred) || available[0];
          if (choice) {
            attemptedChoices.add(radios[0]);
            choice.click();
          }
        }
        if (allowed.some(radio => radio.checked)) ratings++;
        else if (radios.some(isEditable)) review++;
      }

      const title = question.querySelector(selectors.title)?.textContent || '';
      const isSuggestion = /建议|意见|改进|有待改善|不足|想对.{0,12}说/.test(title);
      const isReason = /原因|理由|为什么/.test(title);
      const fields = question.querySelectorAll('textarea, input[type="text"]');
      for (const field of fields) {
        if (!isVisible(field) || !isEditable(field)) continue;
        if (isSuggestion && !isReason && field.placeholder !== '请输入填空项内容') {
          if (!field.value.trim() && (manual || !attemptedSuggestions.has(field))) {
            attemptedSuggestions.add(field);
            setFieldValue(field, '无');
          }
          if (field.value.trim()) suggestions++;
          else review++;
        } else if (!field.value.trim()) {
          review++;
        }
      }

      const checkboxes = Array.from(question.querySelectorAll('input[type="checkbox"]'));
      if (checkboxes.some(box => isVisible(box.closest('label') || box) && isEditable(box))
          && !checkboxes.some(box => box.checked)) review++;
    }
    return [
      ratings ? `已选 ${ratings} 项` : '',
      suggestions ? `建议已填 ${suggestions} 项` : '',
      review ? `需检查 ${review} 项` : '',
    ].filter(Boolean).join(' · ') || '请检查问卷中的题目。';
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
    const dialog = field.closest('.am-modal, .ant-modal, [role="dialog"]')
      || field.closest(selectors.dialog);
    const prompt = dialog?.textContent || '';
    if (!/评价较\s*高|评价.{0,10}偏高|为什么.{0,15}评价高|高分原因/.test(prompt)
        || /评价较\s*低|评价为.{0,5}不合格/.test(prompt)) {
      return '请按页面提示填写评价原因。';
    }
    if (field.value.trim()) return '请核对原因后在弹窗确认。';

    const value = reasonInput.value.trim();
    const minimum = Number(prompt.match(/(?:大于等于|不少于|至少)\s*(\d+)\s*(?:个)?字/)?.[1] || 1);
    const maximum = field.maxLength > 0 ? field.maxLength : Infinity;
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
})();

