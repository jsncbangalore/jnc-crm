/*!
 * CRM website lead capture
 * Paste once on a website:
 *   <script src="https://YOUR-CRM-DOMAIN/lead-capture.js" data-key="whk_..." async></script>
 *
 * When a visitor submits an enquiry form on that website, a copy of the details
 * (name, phone, email, company, city, product, message) is sent to the CRM as a new lead.
 * The website's own form keeps working exactly as before; nothing is blocked or changed.
 *
 * Optional attributes on the <script> tag:
 *   data-form="#contact-form"   only watch forms matching this CSS selector
 *   data-debug="true"           log what is sent to the browser console
 * Add data-crm-ignore to any <form> that should never be sent.
 */
(function () {
  'use strict';
  if (window.__crmLeadCapture) return;
  window.__crmLeadCapture = true;

  var script = document.currentScript || (function () {
    var all = document.querySelectorAll('script[src*="lead-capture.js"]');
    return all[all.length - 1];
  })();
  if (!script) return;

  var key = (script.getAttribute('data-key') || '').trim();
  var onlySelector = (script.getAttribute('data-form') || '').trim();
  var debug = script.getAttribute('data-debug') === 'true';
  var log = function () {
    if (debug && window.console) console.log.apply(console, ['[CRM lead capture]'].concat([].slice.call(arguments)));
  };
  if (!key) { log('Missing data-key on the script tag – nothing will be sent.'); return; }

  var origin;
  try { origin = new URL(script.src, location.href).origin; } catch (e) { return; }
  var endpoint = origin + '/api/v1/webhooks/website/' + encodeURIComponent(key);

  // Never send these (passwords, payment, security tokens, captcha)
  var SKIP = /pass(word)?|card|cvv|cvc|cc-?(num|exp)|iban|otp|token|csrf|nonce|captcha|recaptcha|hcaptcha|_wp|__|honeypot/i;

  var RULES = [
    ['email', /e-?mail/],
    ['phone', /phone|mobile|\btel\b|telephone|whats\s?app|contact\s?(no|number)|cell/],
    ['firstName', /first\s?name|fname|given/],
    ['lastName', /last\s?name|lname|surname|family/],
    ['company', /company|organi[sz]ation|business|firm|brand/],
    ['city', /city|town|location|district|place/],
    ['product', /product|service|subject|interest|requirement|category|model|item/],
    ['quantity', /quantity|\bqty\b|units/],
    ['message', /message|comment|enquiry|inquiry|query|details|notes|description|remarks|question/],
    ['name', /name/],
  ];

  function labelText(el) {
    var t = '';
    if (el.id) {
      var lab = document.querySelector('label[for="' + (window.CSS && CSS.escape ? CSS.escape(el.id) : el.id) + '"]');
      if (lab) t += ' ' + lab.textContent;
    }
    var wrap = el.closest && el.closest('label');
    if (wrap) t += ' ' + wrap.textContent;
    return t;
  }

  function describe(el) {
    return [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('autocomplete'), labelText(el)]
      .filter(Boolean).join(' ').toLowerCase().replace(/[_\-\[\]]+/g, ' ');
  }

  function collect(form) {
    var out = {};
    var extras = [];
    var els = form.elements;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var type = (el.type || '').toLowerCase();
      if (!el.name && !el.id) continue;
      if (el.disabled || type === 'password' || type === 'file' || type === 'submit' || type === 'button' || type === 'reset' || type === 'hidden') continue;
      if ((type === 'checkbox' || type === 'radio') && !el.checked) continue;
      var value = el.tagName === 'SELECT' && el.multiple
        ? [].map.call(el.selectedOptions, function (o) { return o.value; }).join(', ')
        : String(el.value || '');
      value = value.trim().slice(0, 2000);
      if (!value) continue;
      var desc = describe(el);
      if (SKIP.test(desc)) continue;

      var field = null;
      if (type === 'email') field = 'email';
      else if (type === 'tel') field = 'phone';
      else {
        for (var r = 0; r < RULES.length; r++) {
          if (RULES[r][1].test(desc)) { field = RULES[r][0]; break; }
        }
      }
      if (!field && el.tagName === 'TEXTAREA') field = 'message';
      if (field === 'name' && /company|business/.test(desc)) field = 'company';

      if (field && !out[field]) out[field] = value;
      else extras.push((el.name || el.id) + ': ' + value);
    }
    if (!out.name && (out.firstName || out.lastName)) out.name = [out.firstName, out.lastName].filter(Boolean).join(' ');
    delete out.firstName; delete out.lastName;
    if (extras.length) out.message = [out.message, extras.join('\n')].filter(Boolean).join('\n\n').slice(0, 4000);
    return out;
  }

  function shouldWatch(form) {
    if (!form || form.tagName !== 'FORM') return false;
    if (form.hasAttribute('data-crm-ignore')) return false;
    if (onlySelector) { try { return form.matches(onlySelector); } catch (e) { return false; } }
    if (form.getAttribute('role') === 'search') return false;
    if (form.querySelector('input[type="password"]')) return false; // login / sign-up forms
    return true;
  }

  var lastSent = new WeakMap();

  function send(form) {
    if (!shouldWatch(form)) return;
    var now = Date.now();
    if (lastSent.get(form) && now - lastSent.get(form) < 4000) return; // same submit fired twice
    var data = collect(form);
    if (!data.phone && !data.email) { log('Skipped a form with no phone or email.', form); return; }
    lastSent.set(form, now);

    data.submissionId = 'wlc_' + now.toString(36) + Math.random().toString(36).slice(2, 8);
    data.page = location.href.slice(0, 500);
    data.formName = (form.getAttribute('name') || form.id || form.getAttribute('aria-label') || '').slice(0, 120);

    var body = new URLSearchParams();
    Object.keys(data).forEach(function (k) { if (data[k]) body.append(k, data[k]); });
    log('Sending', data);

    try {
      fetch(endpoint, { method: 'POST', body: body, keepalive: true, mode: 'cors', credentials: 'omit' })
        .then(function (res) {
          if (res.ok) log('Lead sent to the CRM.');
          else log('The CRM refused the lead (' + res.status + '). Is this website address added in the CRM setup page?');
        })
        .catch(function () { log('Could not reach the CRM. Is this website address added in the CRM setup page?'); });
    } catch (e) { /* never break the website */ }
  }

  // Capture phase: runs before the website's own form scripts, and never stops them.
  document.addEventListener('submit', function (e) {
    try { send(e.target); } catch (err) { /* never break the website */ }
  }, true);

  log('Ready. Watching ' + (onlySelector ? 'forms matching ' + onlySelector : 'enquiry forms on this page') + '.');
})();
