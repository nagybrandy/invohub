# InvoHub for WooCommerce - development

Plugin source: `invohub-for-woocommerce/`. Everything in this folder outside it is dev tooling and is never shipped.

## Checks

| Command (run in `integrations/woocommerce/`) | What it does | Needs |
|---|---|---|
| `php invohub-for-woocommerce/tests/run.php` | Pure unit suite (no WordPress) | PHP |
| `sh tests/zip.test.sh` | Builds the ZIP and asserts its file list | PHP, rsync, zip, msgfmt |
| `sh build-zip.sh` | Writes `dist/invohub-for-woocommerce.zip` | same |

## Integration tests (real WordPress + WooCommerce, HPOS on and off)

One-time setup: `npm install` here, then `composer install` inside `invohub-for-woocommerce/` (dev-only; `vendor/` is git-ignored and never shipped). Docker must be running.

```
npx wp-env start                     # WordPress, latest WooCommerce, this plugin, Plugin Check
npm run test:int                     # HPOS (custom order tables) ON
npm run test:int:legacy              # legacy post storage
npm run plugin-check                 # wp plugin check invohub-for-woocommerce
npx wp-env destroy                   # free the containers when done
```

HTTP is always intercepted with `pre_http_request` by `tests/integration/StubInvoHub.php`; a request to any host other than the configured InvoHub base URL fails the test. No real InvoHub host is contacted and the tests use a fake key.

## Manual smoke test (not automated)

wp-env shop -> local InvoHub dev server in NAV `test`/demo mode (`define( 'INVOHUB_API_BASE', 'http://localhost:8081' )`): a test-mode order shows a dry run in the log; a live-mode HU B2C order produces a draft while the auto-finalize gate is off.
