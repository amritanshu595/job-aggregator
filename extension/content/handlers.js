(function (global) {
  'use strict';

  var JP = (global.JobPilot = global.JobPilot || {});
  if (JP.handlers) return;

  var dom = JP.dom;

  function buildValues(profile) {
    var p = (profile && profile.personal) || {};
    var e = (profile && profile.education) || {};
    var s = (profile && profile.screening) || {};
    var fullName =
      (p.fullName && p.fullName.trim()) ||
      [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
    var location = [p.city, p.state, p.country].filter(Boolean).join(', ');

    return {
      firstName: p.firstName || '',
      lastName: p.lastName || '',
      fullName: fullName,
      email: p.email || '',
      phone: p.phone || '',
      city: p.city || '',
      state: p.state || '',
      country: p.country || '',
      location: location,
      linkedin: p.linkedin || '',
      github: p.github || '',
      portfolio: p.portfolio || '',
      currentCompany: p.currentCompany || '',
      currentTitle: p.currentTitle || '',
      college: e.college || '',
      degree: e.degree || '',
      major: e.major || '',
      cgpa: e.cgpa || '',
      graduationYear: e.graduationYear || '',
      yearsOfExperience: s.yearsOfExperience || '',
      noticePeriod: s.noticePeriod || '',
      workAuthorization: s.workAuthorization || '',
      requiresSponsorship: s.requiresSponsorship || '',
      willingToRelocate: s.willingToRelocate || '',
      expectedCtc: s.expectedCtc || '',
      currentCtc: s.currentCtc || '',
      howDidYouHear: s.howDidYouHear || '',
      resume: (profile && profile.resume) || null
    };
  }

  function tryFill(el, value, touched, markFilled) {
    if (!el || !value || touched.has(el)) return false;
    if (!dom.isVisible(el) || !dom.isEmptyField(el)) return false;
    var ok = dom.setNativeValue(el, value);
    if (ok) {
      touched.add(el);
      markFilled(el);
    }
    return ok;
  }

  function tryAttachResume(el, resumeObj, touched, markFilled) {
    if (!el || !resumeObj || touched.has(el)) return false;
    if (el.type !== 'file' || !dom.isEmptyField(el)) return false;
    var ok = dom.attachResumeFile(el, resumeObj);
    if (ok) {
      touched.add(el);
      markFilled(el);
    }
    return ok;
  }

  function isResumeFileInput(el) {
    var text = dom.getFieldLabelText(el).toLowerCase();
    return /resume|cv|curriculum/.test(text) || el.accept.toLowerCase().indexOf('pdf') !== -1;
  }

  function isCoverLetterInput(el) {
    var text = dom.getFieldLabelText(el).toLowerCase();
    return /cover[\s_-]*letter/.test(text);
  }

  function fillBySelectors(mappings, values, touched, markFilled) {
    mappings.forEach(function (pair) {
      var selector = pair[0];
      var key = pair[1];
      var val = values[key];
      if (!val) return;
      var nodes = document.querySelectorAll(selector);
      nodes.forEach(function (el) {
        if (el.type === 'file') {
          tryAttachResume(el, val, touched, markFilled);
        } else {
          tryFill(el, val, touched, markFilled);
        }
      });
    });
  }

  function runGreenhouse(values, touched, markFilled) {
    var mappings = [
      ['#first_name', 'firstName'],
      ['#last_name', 'lastName'],
      ['#email', 'email'],
      ['#phone', 'phone'],
      ['#job_application_location', 'location'],
      ['input[name*="linkedin" i], input[id*="linkedin" i]', 'linkedin'],
      ['input[name*="github" i], input[id*="github" i]', 'github'],
      ['input[name*="website" i], input[id*="website" i], input[name*="portfolio" i]', 'portfolio']
    ];
    fillBySelectors(mappings, values, touched, markFilled);

    if (values.resume) {
      var fileInputs = document.querySelectorAll(
        '#resume_fieldset input[type="file"], input[type="file"][name*="resume" i], input[type="file"]#resume'
      );
      fileInputs.forEach(function (el) {
        if (!isCoverLetterInput(el)) {
          tryAttachResume(el, values.resume, touched, markFilled);
        }
      });
    }
  }

  function runLever(values, touched, markFilled) {
    var mappings = [
      ['input[name="name"]', 'fullName'],
      ['input[name="email"]', 'email'],
      ['input[name="phone"]', 'phone'],
      ['input[name="org"]', 'currentCompany'],
      ['input[name="urls[LinkedIn]"]', 'linkedin'],
      ['input[name="urls[GitHub]"]', 'github'],
      ['input[name="urls[Portfolio]"]', 'portfolio'],
      ['input[name="urls[Other]"]', 'portfolio']
    ];
    fillBySelectors(mappings, values, touched, markFilled);

    if (values.resume) {
      var leverFiles = document.querySelectorAll(
        'input[type="file"][name="resume"], input[type="file"].application-file-input'
      );
      leverFiles.forEach(function (el) {
        tryAttachResume(el, values.resume, touched, markFilled);
      });
    }
  }

  function runWorkday(values, touched, markFilled, markReview) {
    var mappings = [
      ['[data-automation-id="legalNameSection_firstName"]', 'firstName'],
      ['[data-automation-id="legalNameSection_lastName"]', 'lastName'],
      ['[data-automation-id="addressSection_city"]', 'city'],
      ['[data-automation-id="addressSection_countryRegion"]', 'state'],
      ['[data-automation-id="phone-number"]', 'phone'],
      ['[data-automation-id="email"]', 'email'],
      ['[data-automation-id="linkedinQuestion"]', 'linkedin'],
      ['[data-automation-id="website"]', 'portfolio']
    ];
    fillBySelectors(mappings, values, touched, markFilled);

    if (values.resume) {
      var wdFiles = document.querySelectorAll(
        'input[data-automation-id="file-upload-input-ref"], [data-automation-id*="resume" i] input[type="file"]'
      );
      wdFiles.forEach(function (el) {
        tryAttachResume(el, values.resume, touched, markFilled);
      });
    }

    // Flag custom Workday listbox dropdowns for quick human selection
    var listboxes = document.querySelectorAll('button[aria-haspopup="listbox"]');
    listboxes.forEach(function (btn) {
      if (!dom.isVisible(btn)) return;
      var text = (btn.textContent || '').trim().toLowerCase();
      if (!text || text === 'select one' || text === 'select' || text === 'choose one') {
        markReview(btn);
      }
    });
  }

  var GENERIC_RULES = [
    { key: 'email', pattern: /\b(e-?mail|email\s*address)\b/i },
    { key: 'firstName', pattern: /\b(first[\s_-]*name|given[\s_-]*name|legalname.*first)\b/i },
    { key: 'lastName', pattern: /\b(last[\s_-]*name|family[\s_-]*name|surname|legalname.*last)\b/i },
    { key: 'fullName', pattern: /\b(full[\s_-]*name|your[\s_-]*name|candidate[\s_-]*name)\b/i },
    { key: 'phone', pattern: /\b(phone|mobile|telephone|cell|contact[\s_-]*number)\b/i },
    { key: 'linkedin', pattern: /\b(linkedin)\b/i },
    { key: 'github', pattern: /\b(github)\b/i },
    { key: 'portfolio', pattern: /\b(portfolio|personal[\s_-]*(site|website)|website[\s_-]*url)\b/i },
    { key: 'currentCompany', pattern: /\b(current[\s_-]*(company|employer|organization)|company[\s_-]*name)\b/i },
    { key: 'currentTitle', pattern: /\b(current[\s_-]*(title|role|position|designation)|job[\s_-]*title)\b/i },
    { key: 'city', pattern: /\b(city|town)\b/i },
    { key: 'state', pattern: /\b(state|province|region)\b/i },
    { key: 'country', pattern: /\b(country)\b/i },
    { key: 'location', pattern: /\b(location|address)\b/i },
    { key: 'college', pattern: /\b(college|university|school|institution)\b/i },
    { key: 'degree', pattern: /\b(degree|qualification)\b/i },
    { key: 'major', pattern: /\b(major|field[\s_-]*of[\s_-]*study|branch|specialization|discipline)\b/i },
    { key: 'cgpa', pattern: /\b(cgpa|gpa|grade[\s_-]*point)\b/i },
    { key: 'graduationYear', pattern: /\b(graduation[\s_-]*year|grad[\s_-]*year|year[\s_-]*of[\s_-]*graduation|passing[\s_-]*year)\b/i },
    { key: 'yearsOfExperience', pattern: /\b(years[\s_-]*of[\s_-]*experience|total[\s_-]*experience|yoe|work[\s_-]*experience)\b/i },
    { key: 'noticePeriod', pattern: /\b(notice[\s_-]*period|availability|when[\s_-]*can[\s_-]*you[\s_-]*start)\b/i },
    { key: 'requiresSponsorship', pattern: /\b(sponsor(ship)?|visa[\s_-]*sponsor)\b/i },
    { key: 'workAuthorization', pattern: /\b(work[\s_-]*authoriz|legally[\s_-]*authoriz|authorized[\s_-]*to[\s_-]*work)\b/i },
    { key: 'willingToRelocate', pattern: /\b(relocat(e|ion))\b/i },
    { key: 'expectedCtc', pattern: /\b(expected[\s_-]*(ctc|salary|compensation|pay)|desired[\s_-]*salary)\b/i },
    { key: 'currentCtc', pattern: /\b(current[\s_-]*(ctc|salary|compensation|pay))\b/i },
    { key: 'howDidYouHear', pattern: /\b(how[\s_-]*did[\s_-]*you[\s_-]*hear|referral[\s_-]*source|source)\b/i }
  ];

  function runGeneric(values, touched, markFilled) {
    var controls = document.querySelectorAll('input, select');
    controls.forEach(function (el) {
      if (touched.has(el) || !dom.isVisible(el) || !dom.isEmptyField(el)) return;
      var type = (el.type || '').toLowerCase();
      if (
        type === 'submit' ||
        type === 'button' ||
        type === 'reset' ||
        type === 'checkbox' ||
        type === 'radio' ||
        type === 'hidden' ||
        type === 'password' ||
        type === 'search'
      ) {
        return;
      }

      if (type === 'file') {
        if (values.resume && isResumeFileInput(el) && !isCoverLetterInput(el)) {
          tryAttachResume(el, values.resume, touched, markFilled);
        }
        return;
      }

      var labelText = dom.getFieldLabelText(el);
      if (!labelText) return;

      for (var i = 0; i < GENERIC_RULES.length; i++) {
        var rule = GENERIC_RULES[i];
        var val = values[rule.key];
        if (!val) continue;
        if (rule.pattern.test(labelText)) {
          tryFill(el, val, touched, markFilled);
          break;
        }
      }
    });
  }

  function flagNeedsReview(touched, markReview) {
    var controls = document.querySelectorAll('input, select, textarea');
    controls.forEach(function (el) {
      if (!dom.isVisible(el)) return;
      var type = (el.type || '').toLowerCase();
      if (type === 'submit' || type === 'button' || type === 'reset' || type === 'hidden') return;

      if (el.tagName === 'TEXTAREA' && dom.isEmptyField(el)) {
        markReview(el);
        return;
      }

      if (dom.isRequiredField(el) && dom.isEmptyField(el) && !touched.has(el)) {
        markReview(el);
      }
    });
  }

  function autofill(profile, markFilled, markReview) {
    var values = buildValues(profile);
    var touched = new Set();

    // Run ATS-specific handlers first, then generic fallback for anything remaining
    runGreenhouse(values, touched, markFilled);
    runLever(values, touched, markFilled);
    runWorkday(values, touched, markFilled, markReview);
    runGeneric(values, touched, markFilled);
    flagNeedsReview(touched, markReview);

    return touched;
  }

  JP.handlers = {
    autofill: autofill
  };
})(window);
