# SEO and AI-search release: audit and validation report

Prepared December 29, 2026.

## Baseline and rollback

- `main` HEAD and the live production commit were both `3054941d7f34e428ce3ef4187c3e33445558b984`. There was no divergence to reconcile.
- **Rollback reference:** commit `3054941d7f34e428ce3ef4187c3e33445558b984`, production deploy `6b336ac08ee2cf95a878e504`.

## What the audit found

| Finding | Action |
|---|---|
| `/page` and `/page.html` both return 200. Netlify rewrites internal links to `/page`, but canonicals and the sitemap used `.html`. | Canonicals, `og:url`, sitemap and internal links now use `/page`. Old `.html` addresses still work. |
| Duplicate or conflicting description, Open Graph and Twitter tags on the homepage, framework page and three reports. | One set per page. |
| Most pages had no social image. Report 003 used a relative path to a 2.2 MB photo. | All indexable pages use the existing 1200x630 branded image. |
| Hospitality, Development Readiness, membership, application and Closed Session pages had no canonical. The first two were missing from the sitemap. | Added. |
| Confirmation, survey, debrief, preview and legacy pages were indexable. | `noindex` added to 12 pages. Two already had it. |
| Homepage report rows and advisory cards depended on JavaScript, so crawlers had no links to the reports. | They are now HTML links and headings. The report reader and dialogs still open as before. |
| `/#insights` and `/#contact` links pointed to sections that no longer exist. | Repointed to the research index and inquiry form. |
| The 2027 calendar had lost its machine-readable dates, and one existing test failed on `main`. | Dates restored. The test passes. |

## Structured data decisions

- Organization, Person, WebSite, Service, Article/Report and BreadcrumbList nodes are linked by `@id`.
- Publication dates are month-level because the pages show only a month.
- **Event** markup covers the completed Grenada and Turks & Caicos sessions, whose date, time and online format are documented. Guyana's format is not documented, so it has no markup. The 2027 sessions are "proposed" and "subject to confirmation", so they have none either. Add it when dates are confirmed.
- `participation.html` has no JSON-LD because an existing security test requires every inline script there to be JavaScript.
- No `sameAs` profiles were added, because none are published on the site.

## Files

**New pages:** `government-advisory`, `landowner-advisory`, `institutional-investor-advisory`, `development-readiness-assessment`, `guyana-development-advisory`, `grenada-development-advisory`, `turks-and-caicos-development-advisory` (all `.html`).

**New support files:** `assets/tbg-advisory.css`, `assets/tbg-events.js`, `llms.txt`, `tests/seo.test.js`, `docs/SEO_MEASUREMENT_SETUP.md`, this report.

**Changed:** `robots.txt`, `sitemap.xml`, `index.html`, `institutional-research.html`, the three `executive-intelligence-report-*` pages, `caribbean-renaissance-insights.html`, `hospitality-economic-infrastructure.html`, `development-entitlements-and-development-readiness.html`, `leadership-as-infrastructure.html`.

**Changed in the head or link addresses only:** `caribbean-renaissance.html`, `charter-membership.html`, `participation.html`, `strategic-inquiry.html`, `executive-engagement-assessment.html`, `closed-session-access/index.html`.

**`noindex` tag added:** `assessment.html`, `assessment-thank-you.html`, `executive-assessment-thank-you.html`, `inquiry-thank-you.html`, `thank-you/index.html`, `grenada-post-session-survey.html`, `grenada-post-session-thank-you.html`, `grenada-post-session-email-preview.html`, `TBG_Closed_Executive_Session_Consideration_Form.html`, `index-v8.html`, `closed-session-access/cancel/index.html`, `closed-session-access/success/index.html`. The executive assessment and inquiry confirmation pages also load the event hooks.

**Unchanged, confirmed by SHA-256:** every file under `netlify/`, `netlify.toml` (including headers), `_redirects`, the session registry, the Turnstile client script, the checkout script and styles, `package.json` and all existing tests.

## Validation

| Check | Result |
|---|---|
| Full test suite, with Airtable, Turnstile and email mocked | 82 of 82 passed. Baseline was 72 of 73. |
| New SEO tests: metadata, uniqueness, canonical and sitemap match, robots, JSON-LD parsing and references, internal links | 9 of 9 passed (included above) |
| Form markup compared with production | Identical on every page, including the Code of Conduct asterisk |
| Inline scripts compared with production | Identical except the homepage edit that made the advisory cards static |
| 26 pages at 1360 px and 390 px in Chromium | No script errors, missing local files or sideways scrolling |
| Homepage flow: report reader, advisory dialog, six-question assessment, handoff to the inquiry form | Worked. Nothing was submitted. |

## Not tested

- No live form submission, Airtable write, Turnstile challenge, email, survey or payment was made.
- Existing pages were rendered locally without Google Fonts, so they showed fallback fonts.
- Google's Rich Results Test, Search Console, Safari and Firefox were not used.
- Rankings, rich results and inclusion in AI answers cannot be guaranteed. `llms.txt` is experimental.

## Decisions left to the owner

- The Closed Session checkout page is public but no main page links to it. It remains indexable, as before, and is left out of the sitemap.
- The whole repository is published, so `docs/`, `tests/` and `emails/` can be opened by URL. Moving the site to its own publish folder would fix this but changes the build configuration.
