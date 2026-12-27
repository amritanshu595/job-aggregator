(function () {
  'use strict';

  var JP = window.JobPilotProfile;
  var currentResume = null;

  var form = document.getElementById('profile-form');
  var statusBanner = document.getElementById('status-banner');
  var resumeInput = document.getElementById('resume-file');
  var resumeStatus = document.getElementById('resume-status');
  var removeResumeBtn = document.getElementById('btn-remove-resume');
  var exportBtn = document.getElementById('btn-export');
  var importBtn = document.getElementById('btn-import');
  var importFileInput = document.getElementById('import-file');
  var aiEnabledInput = document.getElementById('aiEnabled');
  var skillsInput = document.getElementById('skills');
  var bioSummaryInput = document.getElementById('bioSummary');
  var ollamaUrlInput = document.getElementById('ollamaUrl');
  var ollamaModelInput = document.getElementById('ollamaModel');
  var testOllamaBtn = document.getElementById('btn-test-ollama');
  var ollamaStatus = document.getElementById('ollama-status');

  function showBanner(message, type) {
    statusBanner.textContent = message;
    statusBanner.className = 'banner ' + (type || 'success');
    statusBanner.hidden = false;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function updateResumeUI(warningText) {
    if (warningText) {
      resumeStatus.textContent = warningText;
      resumeStatus.className = 'resume-status warning';
      removeResumeBtn.hidden = !currentResume;
      return;
    }
    if (currentResume && currentResume.fileName) {
      var approxBytes = Math.floor((currentResume.base64Data.length * 3) / 4);
      resumeStatus.textContent = 'Loaded: ' + currentResume.fileName + ' (~' + formatBytes(approxBytes) + ')';
      resumeStatus.className = 'resume-status loaded';
      removeResumeBtn.hidden = false;
    } else {
      resumeStatus.textContent = 'No resume uploaded.';
      resumeStatus.className = 'resume-status';
      removeResumeBtn.hidden = true;
    }
  }

  function populateForm(profile) {
    var inputs = form.querySelectorAll('input[data-section][data-key]');
    inputs.forEach(function (input) {
      var section = input.getAttribute('data-section');
      var key = input.getAttribute('data-key');
      input.value = (profile[section] && profile[section][key]) ? profile[section][key] : '';
    });
    currentResume = profile.resume || null;
    updateResumeUI();
    var ai = profile.aiSettings || JP.DEFAULT_PROFILE.aiSettings;
    aiEnabledInput.checked = ai.enabled !== false;
    skillsInput.value = profile.skills || '';
    bioSummaryInput.value = profile.bioSummary || '';
    ollamaUrlInput.value = ai.ollamaUrl || 'http://127.0.0.1:11434';
    ollamaModelInput.value = ai.model || 'qwen2.5:3b';
  }

  function collectForm() {
    var profile = JP.cloneDefaults();
    var inputs = form.querySelectorAll('input[data-section][data-key]');
    inputs.forEach(function (input) {
      var section = input.getAttribute('data-section');
      var key = input.getAttribute('data-key');
      profile[section][key] = input.value.trim();
    });
    profile.skills = skillsInput.value.trim();
    profile.bioSummary = bioSummaryInput.value.trim();
    profile.aiSettings = {
      enabled: Boolean(aiEnabledInput.checked),
      ollamaUrl: ollamaUrlInput.value.trim() || 'http://127.0.0.1:11434',
      model: ollamaModelInput.value.trim() || 'qwen2.5:3b'
    };
    profile.resume = currentResume;
    return profile;
  }

  testOllamaBtn.addEventListener('click', function () {
    var url = ollamaUrlInput.value.trim() || 'http://127.0.0.1:11434';
    var model = ollamaModelInput.value.trim() || 'qwen2.5:3b';
    ollamaStatus.textContent = 'Checking Ollama connection...';
    ollamaStatus.className = 'ollama-status';

    chrome.runtime.sendMessage({ type: 'CHECK_OLLAMA', ollamaUrl: url }, function (res) {
      if (chrome.runtime.lastError) {
        ollamaStatus.textContent = 'Error: ' + chrome.runtime.lastError.message;
        ollamaStatus.className = 'ollama-status error';
        return;
      }
      if (!res || !res.ok) {
        ollamaStatus.textContent =
          (res && res.error) ||
          'Could not connect to Ollama. Ensure it is running (and set OLLAMA_ORIGINS=chrome-extension://* if HTTP 403).';
        ollamaStatus.className = 'ollama-status error';
        return;
      }
      var installed = Array.isArray(res.models) ? res.models : [];
      var hasModel = installed.some(function (name) {
        return name === model || name.indexOf(model + ':') === 0 || (model.indexOf(':') === -1 && name.split(':')[0] === model);
      });
      if (hasModel) {
        ollamaStatus.textContent = 'Connected! Model "' + model + '" is installed.';
        ollamaStatus.className = 'ollama-status ok';
      } else {
        ollamaStatus.textContent =
          'Ollama reachable, but "' +
          model +
          '" is not pulled. Run: ollama pull ' +
          model +
          (installed.length ? ' (Installed: ' + installed.join(', ') + ')' : '');
        ollamaStatus.className = 'ollama-status error';
      }
    });
  });

  resumeInput.addEventListener('change', function () {
    var file = resumeInput.files && resumeInput.files[0];
    if (!file) return;

    if (file.size > JP.MAX_RESUME_BYTES) {
      resumeInput.value = '';
      updateResumeUI(
        'File too large (' + formatBytes(file.size) + '). Maximum allowed size is 4 MB. Please upload a smaller PDF.'
      );
      showBanner('Resume rejected: file exceeds the 4 MB limit.', 'error');
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      var result = typeof reader.result === 'string' ? reader.result : '';
      var commaIndex = result.indexOf(',');
      var base64Data = commaIndex >= 0 ? result.slice(commaIndex + 1) : result;
      currentResume = {
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        base64Data: base64Data
      };
      updateResumeUI();
      showBanner('Resume loaded. Click "Save Master Profile" to persist changes.', 'success');
    };
    reader.onerror = function () {
      updateResumeUI('Failed to read the selected file.');
      showBanner('Could not read resume file.', 'error');
    };
    reader.readAsDataURL(file);
  });

  removeResumeBtn.addEventListener('click', function () {
    currentResume = null;
    resumeInput.value = '';
    updateResumeUI();
    showBanner('Resume removed. Click "Save Master Profile" to persist changes.', 'success');
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var profile = collectForm();
    JP.saveProfile(profile)
      .then(function () {
        showBanner('Master profile saved locally.', 'success');
      })
      .catch(function (err) {
        showBanner('Failed to save profile: ' + err.message, 'error');
      });
  });

  exportBtn.addEventListener('click', function () {
    var profile = collectForm();
    var blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'jobpilot-profile.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showBanner('Exported profile backup to jobpilot-profile.json.', 'success');
  });

  importBtn.addEventListener('click', function () {
    importFileInput.click();
  });

  importFileInput.addEventListener('change', function () {
    var file = importFileInput.files && importFileInput.files[0];
    if (!file) return;

    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || '{}'));
        if (parsed && parsed.resume && typeof parsed.resume.base64Data === 'string') {
          var approxBytes = Math.floor((parsed.resume.base64Data.length * 3) / 4);
          if (approxBytes > JP.MAX_RESUME_BYTES) {
            showBanner('Import rejected: embedded resume exceeds 4 MB.', 'error');
            return;
          }
        }
        var merged = JP.mergeProfile(parsed);
        JP.saveProfile(merged)
          .then(function (saved) {
            populateForm(saved);
            showBanner('Profile imported and saved locally.', 'success');
          })
          .catch(function (err) {
            showBanner('Failed to save imported profile: ' + err.message, 'error');
          });
      } catch (err) {
        showBanner('Invalid JSON file: ' + err.message, 'error');
      } finally {
        importFileInput.value = '';
      }
    };
    reader.readAsText(file);
  });

  JP.loadProfile()
    .then(populateForm)
    .catch(function (err) {
      showBanner('Failed to load profile: ' + err.message, 'error');
    });
})();
