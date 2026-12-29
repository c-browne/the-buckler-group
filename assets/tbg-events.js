/* Privacy-safe conversion hooks. See docs/SEO_MEASUREMENT_SETUP.md.
   Emits a same-page "tbg:conversion" CustomEvent and nothing else: no network
   requests, cookies, storage, form values, query strings or identifiers.
   Nothing is measured until a consented listener is deliberately added. */
(function () {
  'use strict';
  function emit(name) {
    try { window.dispatchEvent(new CustomEvent('tbg:conversion', { detail: { name: name, path: location.pathname } })); } catch (e) {}
  }
  function clean(path) { return path.replace(/\.html$/, '').replace(/\/$/, '') || '/'; }

  var OPENS = {
    '/strategic-inquiry': 'inquiry_open',
    '/executive-engagement-assessment': 'executive_assessment_open',
    '/participation': 'session_application_open',
    '/development-readiness-assessment': 'readiness_page_open'
  };
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href]');
    if (!link || link.host !== location.host) return;
    var path = clean(link.pathname);
    if (link.hash === '#readiness') emit('readiness_open');
    else if (path.indexOf('/executive-intelligence-report-') === 0) emit('report_open');
    else if (OPENS[path]) emit(OPENS[path]);
  });

  // The homepage self-assessment marks its section "finished". Only that fact is read, never the answers.
  var readiness = document.getElementById('readiness');
  if (readiness && window.MutationObserver) {
    var done = false;
    new MutationObserver(function () {
      if (!done && readiness.classList.contains('finished')) { done = true; emit('readiness_complete'); }
    }).observe(readiness, { attributes: true, attributeFilter: ['class'] });
  }

  var CONFIRMED = { '/inquiry-thank-you': 'inquiry_confirmation_view', '/executive-assessment-thank-you': 'executive_assessment_confirmation_view' };
  if (CONFIRMED[clean(location.pathname)]) emit(CONFIRMED[clean(location.pathname)]);
})();
