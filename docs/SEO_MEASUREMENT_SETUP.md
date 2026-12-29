# Search Console and conversion measurement setup

No verification token, analytics ID or tracker has been added to the site. Both parts below need a decision or an account owner.

## Google Search Console

1. In Search Console, add a **Domain** property for `thebucklergroup.com`. It covers www and http as well.
2. Google issues a TXT value. Add it as a TXT record on the root domain in Netlify, under the project's domain and DNS settings. Keep the existing SPF record.
3. Verify, then submit `https://thebucklergroup.com/sitemap.xml`.
4. Inspect the homepage, one advisory page and one report. Confirm that Google's chosen canonical is the URL without `.html`.
5. Bing Webmaster Tools can import the property from Search Console.

If DNS is not available, use Google's HTML-file method: add the exact file Google supplies to the repository root.

## Conversion hooks

`assets/tbg-events.js` emits a `tbg:conversion` browser event. It makes no network requests, sets no cookies or storage, and never reads form values, query strings or identifiers. The payload is `{ name, path }`. With no listener attached, nothing is measured.

| Event | Fires when |
|---|---|
| `readiness_open` | A link to the self-assessment is clicked |
| `readiness_complete` | The homepage self-assessment shows its result (answers are not read) |
| `readiness_page_open` | A link to the readiness landing page is clicked |
| `report_open` | A report link is clicked |
| `inquiry_open` | A link to the inquiry form is clicked |
| `executive_assessment_open` | A link to the Executive Engagement Assessment is clicked |
| `session_application_open` | A link to the session application is clicked |
| `inquiry_confirmation_view` | The inquiry confirmation page is viewed |
| `executive_assessment_confirmation_view` | The assessment confirmation page is viewed |

Confirmation views are a proxy, because anyone can open those pages directly. Use the form records as the source of truth. The hooks are deliberately absent from the session application, checkout, survey and access-verification pages. The homepage inquiry dialog reaches the form by script, so it does not emit `inquiry_open`.

To measure these later, choose a provider, update the privacy notice, obtain consent where required, and only then load a listener:

```js
// Load only after consent.
addEventListener('tbg:conversion', e => yourProvider.track(e.detail.name, { path: e.detail.path }));
```
