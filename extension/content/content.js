(function (global) {
  'use strict';

  var JP = (global.JobPilot = global.JobPilot || {});
  if (JP.initialized) return;
  JP.initialized = true;

  var STORAGE_KEY = 'jobpilot_profile';
  var filledSet = new Set();
  var reviewSet = new Set();
  var aiControlsMap = new WeakMap();
  var suppressReviewClear = new WeakSet();
  var statusEl = null;
  var roleLineEl = null;
  var manualJd = '';
  var manualJdDrawer = null;
  var manualJdInput = null;
  var pasteJdToggleBtn = null;

  function truncateLabel(text, max) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, max - 1).trim() + '\u2026';
  }

  function formatRoleSummary(ctx) {
    if (!ctx) return '';
    var title = ctx.jobTitle ? truncateLabel(ctx.jobTitle, 34) : 'Untitled Role';
    var badge = 'Title only';
    if (ctx.source === 'manual') {
      badge = 'Manual JD';
    } else if (ctx.source === 'cache') {
      badge = 'Cached JD';
    } else if (ctx.jobDescription && ctx.jobDescription.length > 0) {
      badge = 'JD detected';
    }
    return 'Role: ' + title + ' \u00B7 ' + badge;
  }

  function updateRoleLine(ctx) {
    if (!roleLineEl) return;
    var text = formatRoleSummary(ctx);
    roleLineEl.textContent = text;
    if (ctx && ctx.jobTitle) {
      roleLineEl.title = ctx.companyName ? ctx.jobTitle + ' at ' + ctx.companyName : ctx.jobTitle;
    } else {
      roleLineEl.title = text;
    }
  }

  function resolveJobContext() {
    if (JP.jobContext && typeof JP.jobContext.extractJobContext === 'function') {
      return JP.jobContext.extractJobContext({ manualJd: manualJd }).then(function (ctx) {
        updateRoleLine(ctx);
        return ctx;
      });
    }
    var fallback = {
      jobTitle: document.title || '',
      companyName: '',
      jobDescription: '',
      source: 'title-only'
    };
    updateRoleLine(fallback);
    return Promise.resolve(fallback);
  }

  function updateStatus(text, isError) {
    if (!statusEl) return;
    if (text) {
      statusEl.textContent = text;
      statusEl.title = text;
      statusEl.classList.toggle('jp-status-error', Boolean(isError));
      statusEl.style.display = 'inline';
    } else {
      statusEl.textContent = '';
      statusEl.title = '';
      statusEl.classList.remove('jp-status-error');
      statusEl.style.display = 'none';
    }
  }

  function updateCounts() {
    if (filledSet.size === 0 && reviewSet.size === 0) {
      updateStatus('');
      return;
    }
    updateStatus(filledSet.size + ' filled \u00B7 ' + reviewSet.size + ' need review', false);
  }

  function clearReviewOnInteract(el) {
    var handler = function () {
      if (suppressReviewClear.has(el)) return;
      if (el.classList.contains('jp-review')) {
        el.classList.remove('jp-review');
        reviewSet.delete(el);
        updateCounts();
      }
    };
    el.addEventListener('input', handler);
    el.addEventListener('change', handler);
    el.addEventListener('blur', handler);
  }

  function extractQuestionText(textarea) {
    var text = JP.dom.getFieldLabelText(textarea);
    if (text && text.length >= 12) return text;

    // Look for nearby preceding heading or label in the parent container
    var parts = text ? [text] : [];
    var prev = textarea.previousElementSibling;
    if (prev && prev.textContent) parts.unshift(prev.textContent.trim());
    var parent = textarea.parentElement;
    if (parent) {
      var heading = parent.querySelector('label, h1, h2, h3, h4, p, legend');
      if (heading && heading.textContent) parts.unshift(heading.textContent.trim());
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function sendDraftMessage(payload) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage(
        Object.assign({ type: 'DRAFT_ANSWER' }, payload),
        function (response) {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(response || { ok: false, error: 'No response from background worker.' });
        }
      );
    });
  }

  function draftForTextarea(textarea) {
    var entry = aiControlsMap.get(textarea);
    var btn = entry ? entry.btn : null;
    var badge = entry ? entry.badge : null;
    var errSpan = entry ? entry.errSpan : null;

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Drafting...';
    }
    if (errSpan) errSpan.textContent = '';

    return Promise.all([loadProfileFromStorage(), resolveJobContext()])
      .then(function (results) {
        var profile = results[0];
        var jobContext = results[1];
        if (!profile) {
          throw new Error('Set up your Master Profile in Options first.');
        }
        var maxLen = textarea.maxLength > 0 ? textarea.maxLength : 0;
        return sendDraftMessage({
          question: extractQuestionText(textarea),
          pageTitle: document.title || '',
          hostname: global.location.hostname || '',
          maxLength: maxLen,
          profile: profile,
          jobContext: {
            jobTitle: jobContext.jobTitle || '',
            companyName: jobContext.companyName || '',
            jobDescription: jobContext.jobDescription || ''
          }
        });
      })
      .then(function (res) {
        if (!res || !res.ok) {
          var errMsg = (res && res.error) || 'Failed to draft answer with Ollama.';
          if (errSpan) errSpan.textContent = errMsg;
          updateStatus(errMsg, true);
          return false;
        }
        suppressReviewClear.add(textarea);
        try {
          JP.dom.setNativeValue(textarea, res.draft);
        } finally {
          suppressReviewClear.delete(textarea);
        }
        // Keep yellow review highlight so user always reviews AI-drafted text
        textarea.classList.remove('jp-filled');
        filledSet.delete(textarea);
        textarea.classList.add('jp-review');
        reviewSet.add(textarea);
        if (badge) badge.style.display = 'inline-block';
        updateCounts();
        return true;
      })
      .catch(function (err) {
        var msg = err.message || 'Ollama drafting error.';
        if (errSpan) errSpan.textContent = msg;
        updateStatus(msg, true);
        return false;
      })
      .finally(function () {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Draft with AI';
        }
      });
  }

  function ensureAiButton(textarea) {
    if (textarea.tagName !== 'TEXTAREA') return;
    if (aiControlsMap.has(textarea)) return;

    var bar = document.createElement('div');
    bar.className = 'jp-ai-bar';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'jp-ai-btn';
    btn.textContent = 'Draft with AI';

    var badge = document.createElement('span');
    badge.className = 'jp-ai-badge';
    badge.textContent = 'AI Draft \u00B7 Review';
    badge.style.display = 'none';

    var errSpan = document.createElement('span');
    errSpan.className = 'jp-ai-error';

    btn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      draftForTextarea(textarea);
    });

    bar.appendChild(btn);
    bar.appendChild(badge);
    bar.appendChild(errSpan);

    if (textarea.parentNode) {
      textarea.parentNode.insertBefore(bar, textarea.nextSibling);
    }

    aiControlsMap.set(textarea, {
      bar: bar,
      btn: btn,
      badge: badge,
      errSpan: errSpan
    });
  }

  function removeAllAiBars() {
    var bars = document.querySelectorAll('.jp-ai-bar');
    bars.forEach(function (bar) {
      bar.remove();
    });
    aiControlsMap = new WeakMap();
  }

  function draftAllEmptyReviewTextareas(pillBtn) {
    var targets = Array.prototype.slice
      .call(reviewSet)
      .filter(function (el) {
        return el.tagName === 'TEXTAREA' && JP.dom.isVisible(el) && JP.dom.isEmptyField(el);
      });

    if (targets.length === 0) {
      updateStatus('No empty yellow textareas to draft.', false);
      return;
    }

    if (pillBtn) pillBtn.disabled = true;
    var index = 0;
    var okCount = 0;

    function next() {
      if (index >= targets.length) {
        if (pillBtn) pillBtn.disabled = false;
        if (okCount > 0) {
          updateStatus('Drafted ' + okCount + '/' + targets.length + ' \u00B7 review yellow fields', false);
        }
        return;
      }
      var ta = targets[index++];
      ensureAiButton(ta);
      updateStatus('Drafting ' + index + '/' + targets.length + '...', false);
      draftForTextarea(ta).then(function (ok) {
        if (ok) okCount++;
        if (ok) {
          next();
        } else if (pillBtn) {
          // Stop batch on connection/config error so user sees the message immediately
          pillBtn.disabled = false;
        }
      });
    }

    next();
  }

  function markFilled(el) {
    el.classList.remove('jp-review');
    reviewSet.delete(el);
    el.classList.add('jp-filled');
    filledSet.add(el);
  }

  function markReview(el) {
    if (el.classList.contains('jp-filled')) return;
    if (el.classList.contains('jp-review')) return;
    el.classList.add('jp-review');
    reviewSet.add(el);
    clearReviewOnInteract(el);
    if (el.tagName === 'TEXTAREA') {
      ensureAiButton(el);
    }
  }

  function clearHighlights() {
    filledSet.forEach(function (el) {
      el.classList.remove('jp-filled');
    });
    reviewSet.forEach(function (el) {
      el.classList.remove('jp-review');
    });
    filledSet.clear();
    reviewSet.clear();
    removeAllAiBars();
    updateStatus('');
  }

  function loadProfileFromStorage() {
    return new Promise(function (resolve, reject) {
      chrome.storage.local.get([STORAGE_KEY], function (result) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(result ? result[STORAGE_KEY] : null);
      });
    });
  }

  function runAutofill() {
    return loadProfileFromStorage().then(function (profile) {
      if (!profile) {
        updateStatus('Set up profile first', true);
        return { filled: 0, review: 0, missingProfile: true };
      }
      clearHighlights();
      JP.handlers.autofill(profile, markFilled, markReview);
      updateCounts();
      resolveJobContext();
      return {
        filled: filledSet.size,
        review: reviewSet.size
      };
    });
  }

  function mountWidget() {
    if (document.getElementById('jp-widget-root')) return;

    var root = document.createElement('div');
    root.id = 'jp-widget-root';

    var pill = document.createElement('div');
    pill.className = 'jp-pill';

    var topRow = document.createElement('div');
    topRow.className = 'jp-pill-row';

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'jp-toggle';
    toggle.title = 'Toggle JobPilot widget';
    toggle.textContent = 'JobPilot';

    var controls = document.createElement('div');
    controls.className = 'jp-controls';

    var btnFill = document.createElement('button');
    btnFill.type = 'button';
    btnFill.className = 'jp-btn jp-btn-fill';
    btnFill.textContent = 'Autofill';

    var btnDraftAll = document.createElement('button');
    btnDraftAll.type = 'button';
    btnDraftAll.className = 'jp-btn jp-btn-ai';
    btnDraftAll.textContent = 'Draft AI';

    var btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'jp-btn jp-btn-clear';
    btnClear.textContent = 'Clear';

    statusEl = document.createElement('span');
    statusEl.className = 'jp-status';
    statusEl.style.display = 'none';

    var metaRow = document.createElement('div');
    metaRow.className = 'jp-meta-row';

    roleLineEl = document.createElement('span');
    roleLineEl.className = 'jp-role-line';
    roleLineEl.textContent = 'Role: Detecting\u2026';

    pasteJdToggleBtn = document.createElement('button');
    pasteJdToggleBtn.type = 'button';
    pasteJdToggleBtn.className = 'jp-paste-jd-toggle';
    pasteJdToggleBtn.textContent = 'Paste JD';

    manualJdDrawer = document.createElement('div');
    manualJdDrawer.className = 'jp-jd-drawer';
    manualJdDrawer.style.display = 'none';

    manualJdInput = document.createElement('textarea');
    manualJdInput.className = 'jp-jd-input';
    manualJdInput.rows = 3;
    manualJdInput.placeholder = 'Paste a few lines of the job description for this page\u2026';

    var jdActions = document.createElement('div');
    jdActions.className = 'jp-jd-actions';

    var jdHint = document.createElement('span');
    jdHint.className = 'jp-jd-hint';
    jdHint.textContent = 'Used for this page only';

    var jdClearBtn = document.createElement('button');
    jdClearBtn.type = 'button';
    jdClearBtn.className = 'jp-jd-clear';
    jdClearBtn.textContent = 'Clear JD';

    toggle.addEventListener('click', function () {
      pill.classList.toggle('jp-collapsed');
    });

    btnFill.addEventListener('click', function () {
      runAutofill().catch(function () {
        updateStatus('Autofill error', true);
      });
    });

    btnDraftAll.addEventListener('click', function () {
      draftAllEmptyReviewTextareas(btnDraftAll);
    });

    btnClear.addEventListener('click', function () {
      clearHighlights();
    });

    pasteJdToggleBtn.addEventListener('click', function () {
      var isOpen = manualJdDrawer.style.display !== 'none';
      manualJdDrawer.style.display = isOpen ? 'none' : 'flex';
      pasteJdToggleBtn.classList.toggle('jp-active', !isOpen);
      if (!isOpen) {
        manualJdInput.focus();
      }
    });

    manualJdInput.addEventListener('input', function () {
      manualJd = manualJdInput.value || '';
      pasteJdToggleBtn.textContent = manualJd.trim() ? 'Paste JD \u2022' : 'Paste JD';
      resolveJobContext();
    });

    jdClearBtn.addEventListener('click', function () {
      manualJd = '';
      manualJdInput.value = '';
      pasteJdToggleBtn.textContent = 'Paste JD';
      resolveJobContext();
    });

    controls.appendChild(btnFill);
    controls.appendChild(btnDraftAll);
    controls.appendChild(btnClear);
    topRow.appendChild(toggle);
    topRow.appendChild(controls);
    topRow.appendChild(statusEl);

    metaRow.appendChild(roleLineEl);
    metaRow.appendChild(pasteJdToggleBtn);

    jdActions.appendChild(jdHint);
    jdActions.appendChild(jdClearBtn);
    manualJdDrawer.appendChild(manualJdInput);
    manualJdDrawer.appendChild(jdActions);

    pill.appendChild(topRow);
    pill.appendChild(metaRow);
    pill.appendChild(manualJdDrawer);
    root.appendChild(pill);
    document.body.appendChild(root);

    resolveJobContext();
  }

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || !message.type) return;
    if (message.type === 'JP_PING') {
      sendResponse({ ok: true });
      return;
    }
    if (message.type === 'JP_AUTOFILL') {
      runAutofill()
        .then(function (result) {
          sendResponse(result);
        })
        .catch(function (err) {
          sendResponse({ error: err.message, filled: 0, review: 0 });
        });
      return true;
    }
    if (message.type === 'JP_CLEAR') {
      clearHighlights();
      sendResponse({ ok: true });
    }
  });

  if (document.body) {
    mountWidget();
  } else {
    document.addEventListener('DOMContentLoaded', mountWidget, { once: true });
  }
})(window);
