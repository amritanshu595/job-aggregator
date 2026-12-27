(function (global) {
  'use strict';

  var JP = (global.JobPilot = global.JobPilot || {});
  if (JP.dom) return;

  function setNativeValue(el, value) {
    if (!el || value === undefined || value === null) return false;
    var stringValue = String(value);

    var tag = el.tagName;
    if (tag === 'SELECT') {
      var matchedOption = findBestSelectOption(el, stringValue);
      if (!matchedOption) return false;
      stringValue = matchedOption.value;
    }

    var proto =
      tag === 'TEXTAREA'
        ? global.HTMLTextAreaElement.prototype
        : tag === 'SELECT'
        ? global.HTMLSelectElement.prototype
        : global.HTMLInputElement.prototype;

    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, stringValue);
    } else {
      el.value = stringValue;
    }

    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function findBestSelectOption(selectEl, target) {
    var needle = String(target || '').trim().toLowerCase();
    if (!needle) return null;

    var options = Array.prototype.slice.call(selectEl.options || []);
    // Exact value or label match
    for (var i = 0; i < options.length; i++) {
      var opt = options[i];
      if (opt.disabled) continue;
      var val = String(opt.value || '').trim().toLowerCase();
      var txt = String(opt.textContent || '').trim().toLowerCase();
      if (val === needle || txt === needle) {
        return opt;
      }
    }
    // Partial match (avoid empty placeholder options)
    for (var j = 0; j < options.length; j++) {
      var opt2 = options[j];
      if (opt2.disabled) continue;
      var val2 = String(opt2.value || '').trim().toLowerCase();
      var txt2 = String(opt2.textContent || '').trim().toLowerCase();
      if (!val2 && !txt2) continue;
      if (txt2 && (txt2.indexOf(needle) !== -1 || needle.indexOf(txt2) !== -1)) {
        return opt2;
      }
      if (val2 && val2.indexOf(needle) !== -1) {
        return opt2;
      }
    }
    return null;
  }

  function attachResumeFile(fileInput, resumeObj) {
    if (!fileInput || fileInput.type !== 'file') return false;
    if (!resumeObj || !resumeObj.base64Data || !resumeObj.fileName) return false;

    try {
      var binary = atob(resumeObj.base64Data);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      var file = new File([bytes], resumeObj.fileName, {
        type: resumeObj.mimeType || 'application/pdf'
      });
      var dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function getFieldLabelText(el) {
    if (!el) return '';
    var parts = [];

    if (el.id) {
      try {
        var escapedId = global.CSS && CSS.escape ? CSS.escape(el.id) : el.id;
        var labelFor = document.querySelector('label[for="' + escapedId + '"]');
        if (labelFor && labelFor.textContent) {
          parts.push(labelFor.textContent);
        }
      } catch (_) {
        // Ignore invalid CSS selector edge cases
      }
    }

    var parentLabel = el.closest ? el.closest('label') : null;
    if (parentLabel && parentLabel.textContent) {
      parts.push(parentLabel.textContent);
    }

    var ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) parts.push(ariaLabel);

    var labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach(function (refId) {
        var refEl = document.getElementById(refId);
        if (refEl && refEl.textContent) parts.push(refEl.textContent);
      });
    }

    var placeholder = el.getAttribute('placeholder');
    if (placeholder) parts.push(placeholder);

    var name = el.getAttribute('name');
    if (name) parts.push(name);

    if (el.id) parts.push(el.id);

    var automationId = el.getAttribute('data-automation-id');
    if (automationId) parts.push(automationId);

    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (el.type === 'hidden') return false;
    if (el.closest && el.closest('#jp-widget-root')) return false;
    if (el.type === 'file') {
      // Many ATS portals visually hide <input type="file"> behind a styled dropzone button
      return true;
    }
    var style = global.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isEmptyField(el) {
    if (!el) return false;
    if (el.type === 'file') {
      return !el.files || el.files.length === 0;
    }
    if (el.tagName === 'SELECT') {
      return !el.value || String(el.value).trim() === '';
    }
    return !el.value || String(el.value).trim() === '';
  }

  function isRequiredField(el) {
    if (!el) return false;
    if (el.required) return true;
    if (el.getAttribute('aria-required') === 'true') return true;
    return false;
  }

  JP.dom = {
    setNativeValue: setNativeValue,
    attachResumeFile: attachResumeFile,
    getFieldLabelText: getFieldLabelText,
    isVisible: isVisible,
    isEmptyField: isEmptyField,
    isRequiredField: isRequiredField
  };
})(window);
