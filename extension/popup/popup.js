(function () {
  'use strict';

  var JP = window.JobPilotProfile;
  var badge = document.getElementById('profile-badge');
  var statusText = document.getElementById('status-text');
  var btnAutofill = document.getElementById('btn-autofill');
  var btnClear = document.getElementById('btn-clear');
  var linkOptions = document.getElementById('link-options');

  function setStatus(text) {
    statusText.textContent = text;
  }

  function getActiveTab() {
    return new Promise(function (resolve, reject) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        var tab = tabs && tabs[0];
        if (!tab || !tab.id) {
          reject(new Error('No active tab found.'));
          return;
        }
        resolve(tab);
      });
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise(function (resolve, reject) {
      chrome.tabs.sendMessage(tabId, message, function (response) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }

  async function ensureInjected(tabId) {
    try {
      await sendTabMessage(tabId, { type: 'JP_PING' });
      return;
    } catch (_) {
      // Not injected yet — inject CSS and scripts programmatically.
    }
    await chrome.scripting.insertCSS({
      target: { tabId: tabId },
      files: ['content/content.css']
    });
    await chrome.scripting.executeScript({
      target: { tabId: tabId },
      files: ['content/dom.js', 'content/jobContext.js', 'content/handlers.js', 'content/content.js']
    });
  }

  btnAutofill.addEventListener('click', async function () {
    try {
      var tab = await getActiveTab();
      if (!tab.url || /^chrome(-extension)?:|^edge:|^about:/i.test(tab.url)) {
        setStatus('Cannot autofill internal browser pages.');
        return;
      }
      await ensureInjected(tab.id);
      var result = await sendTabMessage(tab.id, { type: 'JP_AUTOFILL' });
      if (result && typeof result.filled === 'number') {
        setStatus(result.filled + ' filled \u00B7 ' + result.review + ' need review');
      } else {
        setStatus('Autofill complete. Review highlighted fields.');
      }
    } catch (err) {
      setStatus('Error: ' + err.message);
    }
  });

  btnClear.addEventListener('click', async function () {
    try {
      var tab = await getActiveTab();
      await sendTabMessage(tab.id, { type: 'JP_CLEAR' });
      setStatus('Highlights cleared.');
    } catch (_) {
      setStatus('No active highlights on this page.');
    }
  });

  linkOptions.addEventListener('click', function (event) {
    event.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  JP.loadProfile()
    .then(function (profile) {
      if (JP.isProfileReady(profile)) {
        badge.textContent = 'Profile Ready';
        badge.className = 'badge badge-ready';
      } else {
        badge.textContent = 'Set up your profile';
        badge.className = 'badge badge-pending';
        setStatus('Open "Edit Master Profile" to add your details.');
      }
    })
    .catch(function () {
      badge.textContent = 'Set up your profile';
      badge.className = 'badge badge-pending';
    });
})();
