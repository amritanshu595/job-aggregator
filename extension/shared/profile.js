(function (global) {
  'use strict';

  var STORAGE_KEY = 'jobpilot_profile';
  var MAX_RESUME_BYTES = 4 * 1024 * 1024; // 4 MB

  var DEFAULT_PROFILE = {
    personal: {
      firstName: '',
      lastName: '',
      fullName: '',
      email: '',
      phone: '',
      city: '',
      state: '',
      country: '',
      linkedin: '',
      github: '',
      portfolio: '',
      currentCompany: '',
      currentTitle: ''
    },
    education: {
      college: '',
      degree: '',
      major: '',
      cgpa: '',
      graduationYear: ''
    },
    screening: {
      yearsOfExperience: '',
      noticePeriod: '',
      workAuthorization: '',
      requiresSponsorship: '',
      willingToRelocate: '',
      expectedCtc: '',
      currentCtc: '',
      howDidYouHear: ''
    },
    skills: '',
    bioSummary: '',
    aiSettings: {
      enabled: true,
      ollamaUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:3b'
    },
    resume: null // { fileName, mimeType, base64Data }
  };

  function cloneDefaults() {
    return {
      personal: Object.assign({}, DEFAULT_PROFILE.personal),
      education: Object.assign({}, DEFAULT_PROFILE.education),
      screening: Object.assign({}, DEFAULT_PROFILE.screening),
      skills: '',
      bioSummary: '',
      aiSettings: Object.assign({}, DEFAULT_PROFILE.aiSettings),
      resume: null
    };
  }

  function mergeProfile(raw) {
    var base = cloneDefaults();
    if (!raw || typeof raw !== 'object') {
      return base;
    }
    ['personal', 'education', 'screening'].forEach(function (section) {
      if (raw[section] && typeof raw[section] === 'object') {
        Object.keys(base[section]).forEach(function (key) {
          if (typeof raw[section][key] === 'string') {
            base[section][key] = raw[section][key];
          }
        });
      }
    });
    if (typeof raw.skills === 'string') {
      base.skills = raw.skills;
    }
    if (typeof raw.bioSummary === 'string') {
      base.bioSummary = raw.bioSummary;
    }
    if (raw.aiSettings && typeof raw.aiSettings === 'object') {
      if (typeof raw.aiSettings.enabled === 'boolean') {
        base.aiSettings.enabled = raw.aiSettings.enabled;
      }
      if (typeof raw.aiSettings.ollamaUrl === 'string' && raw.aiSettings.ollamaUrl.trim()) {
        base.aiSettings.ollamaUrl = raw.aiSettings.ollamaUrl.trim();
      }
      if (typeof raw.aiSettings.model === 'string' && raw.aiSettings.model.trim()) {
        base.aiSettings.model = raw.aiSettings.model.trim();
      }
    }
    if (
      raw.resume &&
      typeof raw.resume === 'object' &&
      typeof raw.resume.fileName === 'string' &&
      typeof raw.resume.base64Data === 'string'
    ) {
      base.resume = {
        fileName: raw.resume.fileName,
        mimeType: raw.resume.mimeType || 'application/pdf',
        base64Data: raw.resume.base64Data
      };
    }
    return base;
  }

  function loadProfile() {
    return new Promise(function (resolve, reject) {
      chrome.storage.local.get([STORAGE_KEY], function (result) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(mergeProfile(result ? result[STORAGE_KEY] : null));
      });
    });
  }

  function saveProfile(profile) {
    var clean = mergeProfile(profile);
    return new Promise(function (resolve, reject) {
      var payload = {};
      payload[STORAGE_KEY] = clean;
      chrome.storage.local.set(payload, function () {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(clean);
      });
    });
  }

  function isProfileReady(profile) {
    if (!profile || !profile.personal) return false;
    var p = profile.personal;
    return Boolean(
      (p.firstName && p.firstName.trim()) ||
      (p.fullName && p.fullName.trim()) ||
      (p.email && p.email.trim())
    );
  }

  global.JobPilotProfile = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_RESUME_BYTES: MAX_RESUME_BYTES,
    DEFAULT_PROFILE: DEFAULT_PROFILE,
    cloneDefaults: cloneDefaults,
    mergeProfile: mergeProfile,
    loadProfile: loadProfile,
    saveProfile: saveProfile,
    isProfileReady: isProfileReady
  };
})(window);
