(function (global) {
  'use strict';

  var JP = (global.JobPilot = global.JobPilot || {});
  if (JP.jobContext) return;

  var CACHE_PREFIX = 'jobpilot_jd_cache:';
  var CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
  var MAX_JD_CHARS = 1800;
  var MIN_CACHE_JD_CHARS = 120;

  var BOILERPLATE_PATTERNS = [
    /\b(?:equal\s+(?:employment\s+)?opportunity(?:\s+employer)?|eeo\s+(?:statement|policy|is\s+the\s+law))\b/i,
    /\be-?verify\b/i,
    /\bprivacy\s+(?:notice|policy|statement)\b/i,
    /\bnotice\s+to\s+(?:job\s+)?applicants\b/i,
    /\bcalifornia\s+(?:consumer\s+)?privacy\b/i,
    /\breasonable\s+accommodation(?:s)?\s+(?:for\s+individuals\s+with\s+disabilities|to\s+complete)/i,
    /\bwe\s+are\s+an\s+equal\s+opportunity\b/i,
    /\ball\s+qualified\s+applicants\s+will\s+receive\s+consideration\b/i
  ];

  function getCacheKey() {
    var host = (global.location && global.location.hostname) || '__local_file__';
    return CACHE_PREFIX + host.toLowerCase();
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.closest && el.closest('#jp-widget-root')) return false;
    if (JP.dom && typeof JP.dom.isVisible === 'function' && /INPUT|SELECT|TEXTAREA|BUTTON/.test(el.tagName)) {
      return JP.dom.isVisible(el);
    }
    var style = global.getComputedStyle ? global.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (rect && rect.width === 0 && rect.height === 0) return false;
    return true;
  }

  function cleanText(raw) {
    return String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function stripHtmlToText(html) {
    if (!html) return '';
    try {
      var parser = new DOMParser();
      var doc = parser.parseFromString(String(html), 'text/html');
      doc.querySelectorAll('script, style, noscript, svg').forEach(function (node) {
        node.remove();
      });
      doc.querySelectorAll('br, p, li, div, h1, h2, h3, h4, h5, h6, tr').forEach(function (node) {
        node.appendChild(doc.createTextNode('\n'));
      });
      return cleanText(doc.body ? doc.body.textContent : '');
    } catch (_) {
      return cleanText(String(html).replace(/<[^>]+>/g, ' '));
    }
  }

  function extractCleanNodeText(el, removeSelectors) {
    if (!el) return '';
    var clone = el.cloneNode(true);
    var toRemove = (removeSelectors || []).concat([
      'script',
      'style',
      'noscript',
      'svg',
      '#jp-widget-root'
    ]);
    toRemove.forEach(function (sel) {
      clone.querySelectorAll(sel).forEach(function (n) {
        n.remove();
      });
    });
    clone.querySelectorAll('br, p, li, h1, h2, h3, h4, h5, h6').forEach(function (node) {
      node.appendChild(document.createTextNode('\n'));
    });
    return cleanText(clone.textContent || '');
  }

  function stripBoilerplate(text) {
    var out = cleanText(text);
    if (!out) return '';

    var earliestCut = -1;
    for (var i = 0; i < BOILERPLATE_PATTERNS.length; i++) {
      var match = BOILERPLATE_PATTERNS[i].exec(out);
      if (match && match.index >= 200) {
        // Walk back to the start of the line/paragraph containing the boilerplate marker
        var lineStart = out.lastIndexOf('\n', match.index);
        var cutAt = lineStart >= 120 ? lineStart : match.index;
        if (earliestCut === -1 || cutAt < earliestCut) {
          earliestCut = cutAt;
        }
      }
    }
    if (earliestCut !== -1) {
      out = out.slice(0, earliestCut).trim();
    }
    return out;
  }

  function truncateCleanly(text, maxChars) {
    var out = cleanText(text);
    if (out.length <= maxChars) return out;

    var slice = out.slice(0, maxChars);
    var minSentenceCut = Math.floor(maxChars * 0.6);

    // Prefer sentence or line boundary
    var lastNewline = slice.lastIndexOf('\n');
    var lastPeriod = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('? ')
    );
    var sentenceCut = Math.max(lastNewline, lastPeriod !== -1 ? lastPeriod + 1 : -1);
    if (sentenceCut >= minSentenceCut) {
      return slice.slice(0, sentenceCut).trim();
    }

    // Fall back to word boundary
    var lastSpace = slice.lastIndexOf(' ');
    if (lastSpace >= Math.floor(maxChars * 0.45)) {
      return slice.slice(0, lastSpace).trim();
    }
    return slice.trim();
  }

  function cleanDescription(raw) {
    return truncateCleanly(stripBoilerplate(raw), MAX_JD_CHARS);
  }

  function getMetaContent(selector) {
    var el = document.querySelector(selector);
    return el && el.content ? cleanText(el.content) : '';
  }

  function inferCompanyFromHostname() {
    var host = (global.location && global.location.hostname) || '';
    if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return '';
    var parts = host.split('.').filter(Boolean);
    var skip = { www: 1, jobs: 1, careers: 1, apply: 1, boards: 1, 'job-boards': 1, hiring: 1, wd1: 1, wd3: 1, wd5: 1, wd12: 1 };
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].toLowerCase();
      if (!skip[p] && !/^wd\d+$/.test(p) && p !== 'myworkdayjobs' && p !== 'greenhouse' && p !== 'lever' && p !== 'smartrecruiters' && p !== 'eightfold' && p !== 'com' && p !== 'io' && p !== 'co' && p !== 'org' && p !== 'net') {
        return parts[i].replace(/[-_]+/g, ' ').replace(/\b\w/g, function (c) {
          return c.toUpperCase();
        });
      }
    }
    return '';
  }

  function getFirstVisibleText(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var els = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        if (isElementVisible(el)) {
          var t = cleanText(el.textContent || '');
          if (t) return t;
        }
      }
    }
    return '';
  }

  function findJobPostingInJsonLd(node) {
    if (!node) return null;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        var found = findJobPostingInJsonLd(node[i]);
        if (found) return found;
      }
      return null;
    }
    if (typeof node !== 'object') return null;

    var type = node['@type'];
    var isJobPosting =
      type === 'JobPosting' ||
      (Array.isArray(type) && type.indexOf('JobPosting') !== -1);
    if (isJobPosting) return node;

    if (node['@graph']) {
      return findJobPostingInJsonLd(node['@graph']);
    }
    return null;
  }

  function extractFromJsonLd() {
    var scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (var i = 0; i < scripts.length; i++) {
      var raw = scripts[i].textContent || '';
      if (!raw.trim()) continue;
      try {
        var parsed = JSON.parse(raw);
        var job = findJobPostingInJsonLd(parsed);
        if (job) {
          var company = '';
          if (job.hiringOrganization) {
            company =
              typeof job.hiringOrganization === 'string'
                ? cleanText(job.hiringOrganization)
                : cleanText(job.hiringOrganization.name || '');
          }
          var desc = job.description ? cleanDescription(stripHtmlToText(job.description)) : '';
          return {
            jobTitle: cleanText(job.title || ''),
            companyName: company,
            jobDescription: desc,
            source: 'json-ld'
          };
        }
      } catch (_) {
        // Ignore malformed JSON-LD blocks
      }
    }
    return null;
  }

  function extractGreenhouse() {
    var host = (global.location && global.location.hostname) || '';
    var hasGhMarkers =
      host.indexOf('greenhouse.io') !== -1 ||
      Boolean(document.querySelector('.app-title, .job-post-content'));
    if (!hasGhMarkers) return null;

    var title = getFirstVisibleText(['.app-title', 'h1']);
    var company = getFirstVisibleText(['.company-name']) || getMetaContent('meta[property="og:site_name"]');
    var descEl = document.querySelector('.job-post-content') || document.querySelector('#content');
    var desc = descEl
      ? cleanDescription(extractCleanNodeText(descEl, ['form', '#application_form', '#application', 'nav', 'header', 'footer']))
      : '';

    if (!title && !desc) return null;
    return {
      jobTitle: title,
      companyName: company,
      jobDescription: desc,
      source: 'greenhouse'
    };
  }

  function extractLever() {
    var host = (global.location && global.location.hostname) || '';
    var hasLeverMarkers =
      host.indexOf('lever.co') !== -1 ||
      Boolean(document.querySelector('.posting-headline h2'));
    if (!hasLeverMarkers) return null;

    var title = getFirstVisibleText(['.posting-headline h2', 'h1']);
    var company = getMetaContent('meta[property="og:site_name"]') || inferCompanyFromHostname();
    var sections = document.querySelectorAll('.section-wrapper');
    var chunks = [];
    sections.forEach(function (sec) {
      if (sec.id === 'application-form' || (sec.closest && sec.closest('#application-form'))) return;
      if (sec.querySelector && sec.querySelector('#application-form')) return;
      var txt = extractCleanNodeText(sec, ['#application-form', 'form', 'nav', 'header', 'footer']);
      if (txt) chunks.push(txt);
    });
    var desc = cleanDescription(chunks.join('\n\n'));

    if (!title && !desc) return null;
    return {
      jobTitle: title,
      companyName: company,
      jobDescription: desc,
      source: 'lever'
    };
  }

  function extractWorkday() {
    var host = (global.location && global.location.hostname) || '';
    var hasWdMarkers =
      host.indexOf('myworkdayjobs.com') !== -1 ||
      Boolean(
        document.querySelector(
          '[data-automation-id="jobPostingHeader"], [data-automation-id="jobPostingDescription"]'
        )
      );
    if (!hasWdMarkers) return null;

    var title = getFirstVisibleText([
      'h2[data-automation-id="jobPostingHeader"]',
      '[data-automation-id="jobPostingHeader"]',
      'h1'
    ]);
    var company = getMetaContent('meta[property="og:site_name"]') || inferCompanyFromHostname();
    var descEl = document.querySelector('[data-automation-id="jobPostingDescription"]');
    var desc = descEl
      ? cleanDescription(extractCleanNodeText(descEl, ['form', 'nav', 'header', 'footer']))
      : '';

    if (!title && !desc) return null;
    return {
      jobTitle: title,
      companyName: company,
      jobDescription: desc,
      source: 'workday'
    };
  }

  function extractGeneric() {
    var title = getFirstVisibleText(['h1']) || cleanText(document.title || '');
    var company = getMetaContent('meta[property="og:site_name"]') || inferCompanyFromHostname();

    var candidateSelectors = [
      '#job-description',
      '[id*="job-description"]',
      '[class*="job-description"]',
      '[data-testid*="description"]',
      '[itemprop="description"]',
      'article',
      'main',
      '[role="main"]'
    ];

    var bestText = '';
    var seen = new Set();
    candidateSelectors.forEach(function (sel) {
      var nodes = document.querySelectorAll(sel);
      nodes.forEach(function (node) {
        if (seen.has(node)) return;
        seen.add(node);
        if (!isElementVisible(node)) return;
        if (node.closest && node.closest('form, nav, header, footer')) return;
        var txt = extractCleanNodeText(node, ['form', 'nav', 'header', 'footer']);
        if (txt.length > bestText.length) {
          bestText = txt;
        }
      });
    });

    var desc = cleanDescription(bestText);
    return {
      jobTitle: title,
      companyName: company,
      jobDescription: desc,
      source: desc ? 'generic' : 'title-only'
    };
  }

  function extractFromDom() {
    var jsonLd = extractFromJsonLd();
    if (jsonLd && (jsonLd.jobDescription.length > MIN_CACHE_JD_CHARS || jsonLd.jobTitle)) {
      if (!jsonLd.companyName) {
        jsonLd.companyName = getMetaContent('meta[property="og:site_name"]') || inferCompanyFromHostname();
      }
      if (jsonLd.jobDescription.length > MIN_CACHE_JD_CHARS) {
        return jsonLd;
      }
    }

    var ats = extractGreenhouse() || extractLever() || extractWorkday();
    if (ats) {
      if (!ats.jobTitle && jsonLd && jsonLd.jobTitle) ats.jobTitle = jsonLd.jobTitle;
      if (!ats.companyName && jsonLd && jsonLd.companyName) ats.companyName = jsonLd.companyName;
      if (!ats.jobDescription && jsonLd && jsonLd.jobDescription) ats.jobDescription = jsonLd.jobDescription;
      if (ats.jobDescription.length > MIN_CACHE_JD_CHARS) return ats;
    }

    var generic = extractGeneric();
    if (ats) {
      return {
        jobTitle: ats.jobTitle || generic.jobTitle || (jsonLd ? jsonLd.jobTitle : ''),
        companyName: ats.companyName || generic.companyName || (jsonLd ? jsonLd.companyName : ''),
        jobDescription: ats.jobDescription || generic.jobDescription || (jsonLd ? jsonLd.jobDescription : ''),
        source: ats.jobDescription ? ats.source : generic.jobDescription ? generic.source : ats.source
      };
    }
    if (jsonLd) {
      return {
        jobTitle: jsonLd.jobTitle || generic.jobTitle,
        companyName: jsonLd.companyName || generic.companyName,
        jobDescription: jsonLd.jobDescription || generic.jobDescription,
        source: jsonLd.jobDescription ? jsonLd.source : generic.source
      };
    }
    return generic;
  }

  function readCachedContext() {
    return new Promise(function (resolve) {
      if (!global.chrome || !chrome.storage || !chrome.storage.local) {
        resolve(null);
        return;
      }
      var key = getCacheKey();
      chrome.storage.local.get([key], function (result) {
        if (chrome.runtime.lastError || !result || !result[key]) {
          resolve(null);
          return;
        }
        var entry = result[key];
        if (!entry || !entry.savedAt || Date.now() - entry.savedAt > CACHE_TTL_MS) {
          resolve(null);
          return;
        }
        resolve(entry);
      });
    });
  }

  function saveCachedContext(ctx) {
    if (!global.chrome || !chrome.storage || !chrome.storage.local) return;
    if (!ctx || !ctx.jobDescription || ctx.jobDescription.length <= MIN_CACHE_JD_CHARS) return;

    var key = getCacheKey();
    var payload = {};
    payload[key] = {
      jobTitle: ctx.jobTitle || '',
      companyName: ctx.companyName || '',
      jobDescription: ctx.jobDescription,
      url: (global.location && global.location.href) || '',
      savedAt: Date.now()
    };
    chrome.storage.local.set(payload);
  }

  function extractJobContext(options) {
    var manualJd = options && typeof options.manualJd === 'string' ? cleanDescription(options.manualJd) : '';
    var domCtx = extractFromDom();

    if (manualJd) {
      return Promise.resolve({
        jobTitle: domCtx.jobTitle || '',
        companyName: domCtx.companyName || '',
        jobDescription: manualJd,
        source: 'manual'
      });
    }

    if (domCtx.jobDescription && domCtx.jobDescription.length > MIN_CACHE_JD_CHARS) {
      saveCachedContext(domCtx);
      return Promise.resolve(domCtx);
    }

    return readCachedContext().then(function (cached) {
      if (cached && cached.jobDescription) {
        return {
          jobTitle: domCtx.jobTitle || cached.jobTitle || '',
          companyName: domCtx.companyName || cached.companyName || '',
          jobDescription: cached.jobDescription,
          source: 'cache'
        };
      }
      return {
        jobTitle: domCtx.jobTitle || '',
        companyName: domCtx.companyName || '',
        jobDescription: domCtx.jobDescription || '',
        source: domCtx.jobDescription ? domCtx.source : 'title-only'
      };
    });
  }

  JP.jobContext = {
    extractJobContext: extractJobContext,
    cleanDescription: cleanDescription,
    MAX_JD_CHARS: MAX_JD_CHARS,
    CACHE_TTL_MS: CACHE_TTL_MS
  };
})(window);
