/*
 * The Buckler Group — authoritative Strategic Session registry.
 *
 * This single file is loaded by the browser (/shared/session-registry.js) and
 * required by the registration function (netlify/functions/airtable.js), so the
 * participation page, the homepage calendar links and the backend allowlist can
 * never drift apart again.
 *
 * - `slug`   is the ?jurisdiction= URL key used by homepage calendar links.
 * - `name`   is the canonical value stored in Airtable "Session Jurisdiction".
 *            Never rename an existing `name`: historical records depend on it.
 * - `label`  is the display text on the participation page.
 * - `status` "open"      — currently offered; accepts applications.
 *            "completed" — held; still accepted so existing referral links
 *                          (e.g. /aarepny) and historical values keep working.
 *            "withdrawn" — kept for historical records only; NEVER accepts new
 *                          applications.
 *
 * This file is public. Never place secrets here.
 */
(function (root, factory) {
  var registry = factory();
  if (typeof module === 'object' && module.exports) module.exports = registry;
  else root.TBG_SESSION_REGISTRY = registry;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SESSIONS = [
    { slug: 'guyana', name: 'Guyana', label: 'Guyana', date: '2026-07-24', dateLabel: 'July 24, 2026', status: 'completed', aliases: [] },
    { slug: 'grenada', name: 'Grenada', label: 'Grenada', date: '2026-09-25', dateLabel: 'September 25, 2026', status: 'completed', aliases: [] },
    { slug: 'turks-caicos', name: 'Turks and Caicos Islands', label: 'Turks & Caicos Islands', date: '2026-10-29', dateLabel: 'October 29, 2026', status: 'completed', aliases: ['turks-and-caicos', 'turks-and-caicos-islands', 'tci'] },
    { slug: 'curacao', name: 'Curaçao', label: 'Curaçao', date: null, dateLabel: null, status: 'withdrawn', aliases: [] },
    { slug: 'st-vincent', name: 'Saint Vincent and the Grenadines', label: 'St. Vincent & the Grenadines', date: '2027-02-19', dateLabel: 'February 19, 2027', status: 'open', aliases: ['saint-vincent', 'st-vincent-and-the-grenadines', 'svg'] },
    { slug: 'belize', name: 'Belize', label: 'Belize', date: '2027-03-12', dateLabel: 'March 12, 2027', status: 'open', aliases: [] },
    { slug: 'suriname', name: 'Suriname', label: 'Suriname', date: '2027-04-16', dateLabel: 'April 16, 2027', status: 'open', aliases: [] },
    { slug: 'saint-lucia', name: 'Saint Lucia', label: 'Saint Lucia', date: '2027-05-21', dateLabel: 'May 21, 2027', status: 'open', aliases: ['st-lucia'] },
    { slug: 'barbados', name: 'Barbados', label: 'Barbados', date: '2027-08-27', dateLabel: 'August 27, 2027', status: 'open', aliases: [] },
    { slug: 'dominican-republic', name: 'Dominican Republic', label: 'Dominican Republic', date: '2027-09-17', dateLabel: 'September 17, 2027', status: 'open', aliases: [] },
    { slug: 'bahamas', name: 'The Bahamas', label: 'The Bahamas', date: '2027-10-15', dateLabel: 'October 15, 2027', status: 'open', aliases: ['the-bahamas'] },
    { slug: 'jamaica', name: 'Jamaica', label: 'Jamaica', date: '2027-11-19', dateLabel: 'November 19, 2027', status: 'open', aliases: [] }
  ];

  var ACCEPTING = { open: true, completed: true };

  // "Turks & Caicos Islands", "turks-caicos", "Curaçao" and "CURACAO" all normalize predictably.
  function normalizeKey(value) {
    var text = value == null ? '' : String(value);
    if (text.normalize) text = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return text.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  }

  var index = Object.create(null);
  SESSIONS.forEach(function (session) {
    Object.freeze(session.aliases);
    Object.freeze(session);
    [session.slug, session.name, session.label].concat(session.aliases).forEach(function (key) {
      var normalized = normalizeKey(key);
      if (index[normalized] && index[normalized] !== session) throw new Error('Duplicate session key: ' + normalized);
      index[normalized] = session;
    });
  });

  function find(value) {
    var key = normalizeKey(value);
    return key ? index[key] || null : null;
  }

  function isAccepting(session) {
    return Boolean(session && ACCEPTING[session.status] === true);
  }

  return Object.freeze({
    sessions: Object.freeze(SESSIONS),
    normalizeKey: normalizeKey,
    find: find,
    isAccepting: isAccepting,
    resolveAccepting: function (value) { var s = find(value); return isAccepting(s) ? s : null; },
    offered: function () { return SESSIONS.filter(function (s) { return s.status === 'open'; }); }
  });
});
