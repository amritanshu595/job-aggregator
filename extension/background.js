(function () {
  'use strict';

  var DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
  var DEFAULT_MODEL = 'qwen2.5:3b';

  var SYSTEM_PROMPT = [
    'You are drafting a job application answer on behalf of the candidate.',
    'Write strictly in the first person ("I", "my") as the candidate.',
    'Highlight the candidate\'s real skills and projects from CANDIDATE PROFILE that best match the TARGET ROLE.',
    'Use ONLY facts grounded in CANDIDATE PROFILE. Strictly NEVER invent skills, experience, tools, employers, metrics, certifications, or degrees that appear only in the TARGET ROLE job description and not in CANDIDATE PROFILE.',
    'Keep the answer concise: 2 to 4 clear, natural sentences (and strictly under any specified character limit).',
    'Output ONLY the final plain-text answer ready to paste directly into the form.',
    'Do NOT include preambles (such as "Sure, here is a draft:"), markdown formatting, bullet points, or surrounding quotes.'
  ].join(' ');

  function normalizeUrl(url) {
    var raw = String(url || DEFAULT_OLLAMA_URL).trim();
    return raw.replace(/\/+$/, '');
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs);
    var opts = Object.assign({}, options, { signal: controller.signal });
    return fetch(url, opts).finally(function () {
      clearTimeout(timer);
    });
  }

  function buildCandidateContext(profile) {
    var p = (profile && profile.personal) || {};
    var e = (profile && profile.education) || {};
    var s = (profile && profile.screening) || {};
    var lines = [];

    var fullName =
      (p.fullName && p.fullName.trim()) ||
      [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
    if (fullName) lines.push('Name: ' + fullName);
    if (p.currentTitle || p.currentCompany) {
      lines.push(
        'Current Role: ' + [p.currentTitle, p.currentCompany].filter(Boolean).join(' at ')
      );
    }
    var loc = [p.city, p.state, p.country].filter(Boolean).join(', ');
    if (loc) lines.push('Location: ' + loc);
    if (e.degree || e.major || e.college) {
      lines.push(
        'Education: ' +
          [e.degree, e.major ? 'in ' + e.major : '', e.college ? 'at ' + e.college : '']
            .filter(Boolean)
            .join(' ') +
          (e.graduationYear ? ' (' + e.graduationYear + ')' : '')
      );
    }
    if (e.cgpa) lines.push('CGPA/GPA: ' + e.cgpa);
    if (s.yearsOfExperience) lines.push('Years of Experience: ' + s.yearsOfExperience);
    if (profile && profile.skills) lines.push('Skills: ' + profile.skills);
    if (profile && profile.bioSummary) lines.push('Background Summary: ' + profile.bioSummary);
    if (p.linkedin) lines.push('LinkedIn: ' + p.linkedin);
    if (p.github) lines.push('GitHub: ' + p.github);
    if (p.portfolio) lines.push('Portfolio: ' + p.portfolio);

    return lines.length ? lines.join('\n') : 'No detailed profile facts provided.';
  }

  function formatHttpError(status, ollamaUrl) {
    if (status === 403) {
      return (
        'Ollama returned HTTP 403 (CORS blocked). ' +
        'Set OLLAMA_ORIGINS=chrome-extension://* and restart Ollama.'
      );
    }
    if (status === 404) {
      return 'Ollama endpoint or model not found (HTTP 404) at ' + ollamaUrl + '.';
    }
    return 'Ollama returned HTTP ' + status + '.';
  }

  function formatNetworkError(err, ollamaUrl, timeoutLabel) {
    if (err && err.name === 'AbortError') {
      return 'Ollama request timed out after ' + timeoutLabel + '.';
    }
    return (
      'Could not reach Ollama at ' +
      ollamaUrl +
      '. Make sure Ollama is running (and set OLLAMA_ORIGINS=chrome-extension://* if blocked).'
    );
  }

  function handleCheckOllama(message) {
    var baseUrl = normalizeUrl(message.ollamaUrl);
    return fetchWithTimeout(baseUrl + '/api/tags', { method: 'GET' }, 5000)
      .then(function (res) {
        if (!res.ok) {
          return {
            ok: false,
            models: [],
            status: res.status,
            error: formatHttpError(res.status, baseUrl)
          };
        }
        return res.json().then(function (data) {
          var models = Array.isArray(data && data.models)
            ? data.models
                .map(function (m) {
                  return m && m.name ? String(m.name) : '';
                })
                .filter(Boolean)
            : [];
          return { ok: true, models: models, error: null };
        });
      })
      .catch(function (err) {
        return {
          ok: false,
          models: [],
          error: formatNetworkError(err, baseUrl, '5s')
        };
      });
  }

  function cleanDraft(text) {
    var out = String(text || '').trim();
    // Strip common accidental surrounding quotes
    if (
      out.length >= 2 &&
      ((out[0] === '"' && out[out.length - 1] === '"') ||
        (out[0] === "'" && out[out.length - 1] === "'"))
    ) {
      out = out.slice(1, -1).trim();
    }
    // Strip accidental leading preamble like "Sure, here's a draft:"
    out = out.replace(/^(sure,?\s*)?(here(?:'s| is)\s+(?:a\s+|your\s+)?(?:draft|answer|response)\s*:?\s*)/i, '');
    return out.trim();
  }

  function handleDraftAnswer(message) {
    var profile = message.profile || {};
    var ai = profile.aiSettings || {};
    if (ai.enabled === false) {
      return Promise.resolve({
        ok: false,
        error: 'AI drafting is disabled in JobPilot Options.'
      });
    }

    var baseUrl = normalizeUrl(ai.ollamaUrl);
    var model = String(ai.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
    var question = String(message.question || '').trim() || 'Open-ended application question';
    var pageTitle = String(message.pageTitle || '').trim();
    var hostname = String(message.hostname || '').trim();
    var maxLength = typeof message.maxLength === 'number' && message.maxLength > 0 ? message.maxLength : 0;
    var jobContext = message.jobContext && typeof message.jobContext === 'object' ? message.jobContext : {};
    var jobTitle = String(jobContext.jobTitle || '').trim();
    var companyName = String(jobContext.companyName || '').trim();
    var jobDescription = String(jobContext.jobDescription || '').trim();

    var roleHeader = '';
    if (jobTitle && companyName) {
      roleHeader = jobTitle + ' at ' + companyName;
    } else {
      roleHeader = jobTitle || companyName || pageTitle;
    }

    var userParts = [
      'CANDIDATE PROFILE:',
      buildCandidateContext(profile),
      '',
      'TARGET ROLE:',
      'Role: ' + [roleHeader, hostname].filter(Boolean).join(' | ')
    ];
    if (jobDescription) {
      userParts.push('Job Description:', jobDescription);
    }
    userParts.push('', 'Question: ' + question);
    if (maxLength) {
      userParts.push('Character Limit: Strictly under ' + maxLength + ' characters.');
    }
    userParts.push('', 'Write the plain-text answer now:');

    var payload = {
      model: model,
      stream: false,
      options: {
        temperature: 0.4
      },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userParts.join('\n') }
      ]
    };

    return fetchWithTimeout(
      baseUrl + '/api/chat',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      },
      45000
    )
      .then(function (res) {
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: formatHttpError(res.status, baseUrl)
          };
        }
        return res.json().then(function (data) {
          var content = data && data.message && data.message.content ? data.message.content : '';
          var draft = cleanDraft(content);
          if (!draft) {
            return { ok: false, error: 'Ollama returned an empty response.' };
          }
          if (maxLength && draft.length > maxLength) {
            draft = draft.slice(0, maxLength).trim();
          }
          return { ok: true, draft: draft };
        });
      })
      .catch(function (err) {
        return {
          ok: false,
          error: formatNetworkError(err, baseUrl, '45s')
        };
      });
  }

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || !message.type) return;

    if (message.type === 'CHECK_OLLAMA') {
      handleCheckOllama(message).then(sendResponse);
      return true;
    }

    if (message.type === 'DRAFT_ANSWER') {
      handleDraftAnswer(message).then(sendResponse);
      return true;
    }
  });
})();
