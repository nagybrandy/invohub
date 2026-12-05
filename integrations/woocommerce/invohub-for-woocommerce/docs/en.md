# InvoHub for WooCommerce - documentation (English)

Hungarian version: [hu.md](hu.md)

> **Status: not launched yet.** The webshop connection in InvoHub is behind its launch gate. This guide describes what the plugin does today so you can set it up for a pilot; it is not a promise of availability. The plugin never calculates VAT or numbers invoices - InvoHub does. Nothing here is tax or legal advice.

Contents: [Requirements](#requirements) · [Install](#install) · [Connect a webshop](#connect-a-webshop) · [Settings reference](#settings-reference) · [Checkout behaviour](#checkout-behaviour) · [Drafts only, and the review list](#drafts-only-and-the-review-list) · [Refunds and "Sztornó szükséges"](#refunds-and-sztornó-szükséges) · [Test mode](#test-mode) · [Data sent to InvoHub](#data-sent-to-invohub) · [Troubleshooting](#troubleshooting) · [Uninstall](#uninstall)

## Requirements

- WordPress 6.5 or newer, PHP 7.4 or newer.
- WooCommerce 8.9 or newer, active. It ships Action Scheduler, which the plugin uses for background sending. The settings page shows whether Action Scheduler is available.
- The plugin declares compatibility with High-Performance Order Storage (HPOS) and with the block-based cart and checkout.
- An InvoHub account where you are the **owner or an admin** (only those roles can create and manage webshop connections), with the company profile filled in. An incomplete company profile keeps orders as drafts.
- Your server must be able to make outgoing HTTPS requests to `https://app.invohub.hu`.

## Install

1. Install and activate WooCommerce.
2. Put the plugin folder `invohub-for-woocommerce` into `wp-content/plugins/` (for example over SFTP) and activate **InvoHub for WooCommerce** under Plugins. A downloadable package is not available yet.
3. On activation the plugin creates its log table and a daily clean-up job, and writes default settings. Test mode is **on** for new installs.
4. A new submenu appears at **WooCommerce → InvoHub számlázás** (shown as "InvoHub invoicing" when the site language is not Hungarian). Opening it needs the `manage_woocommerce` capability (shop manager or administrator).

If WooCommerce is not active, the plugin only shows an error notice in the admin and does nothing else.

## Connect a webshop

1. In InvoHub open **Settings → Webshop kapcsolatok**. Only the workspace owner and admins can create connections; other roles see the list read-only.
2. On the WooCommerce card press **Összekötés**. Enter the shop name and its `https://` web address, then press **Kulcs létrehozása**.
3. InvoHub shows the key **once**: a public key (`ih_pk_...`) and a secret key (`ih_sk_...`). The secret cannot be retrieved later; if you lose it you must rotate the key (**Kulcs cseréje**), which invalidates the old one immediately. The key can only submit orders to this connection (and run the checkout tax-number lookup); it cannot list or download invoices or read your settings.
4. In WordPress open **WooCommerce → InvoHub számlázás** and paste the key into **API key** (**API-kulcs**). **Important:** the plugin expects both parts in one field, joined by a colon, with the public key first:

   ```
   ih_pk_xxx:ih_sk_xxx
   ```

   InvoHub shows the two values separately, so type the colon yourself. A value that does not match this shape is rejected ("That does not look like an InvoHub API key. The previous key was kept.").
5. Save, then press **Test connection** (**Kapcsolat tesztelése**). "Connection works." means the key is valid; InvoHub then flips the connection from "Várakozik az első kapcsolatra" to **Aktív**. "Invalid API key or disabled connection." means the key is wrong or the connection was disconnected. "Could not reach InvoHub. Try again later." is a network problem.

Alternative: define the key in `wp-config.php` instead of the database:

```php
define( 'INVOHUB_API_KEY', 'ih_pk_xxx:ih_sk_xxx' );
```

The settings field is then read-only. Only the last four characters of a saved key are ever displayed.

## Settings reference

All settings live under **WooCommerce → InvoHub számlázás → Settings**.

| Setting | Values | Default | What it does |
|---|---|---|---|
| API key | `ih_pk_...:ih_sk_...` | empty | Authenticates every request. Leave the field empty on save to keep the stored key. Overridden by `INVOHUB_API_KEY` in `wp-config.php`. |
| InvoHub address | read-only | `https://app.invohub.hu` | Not a setting. For staging, define `INVOHUB_API_BASE` in `wp-config.php` (https only; plain http only for `localhost` and `.test` hosts). Anything else falls back to the default. |
| Create the invoice when the order is | Processing / Completed | Completed | The order status that triggers sending. |
| Sending | Automatic / Manual (button on the order) | Automatic | In manual mode nothing is sent until you press the button on the order screen. |
| Test mode | on / off | **on** | Dry run: InvoHub only checks the order. See [Test mode](#test-mode). |
| Invoice links for customers | on / off | on | Adds a PDF download link to customer e-mails and a column under My account → Orders. |
| Company fields at checkout | on / off | on | Shows the company checkbox, tax number and company name at checkout. |

The page also shows, read-only: whether Action Scheduler is available, how many background actions are pending or failed, and whether HPOS is on.

Order screen: every order has an **InvoHub invoice** box with its state (Not sent, Queued, Sent, Invoice issued, Draft waiting for review, Discarded, Failed, Not sent because cancelled or fully refunded) and the invoice number when there is one. The button reads **Create invoice** the first time and **Resend to InvoHub** afterwards. A discarded order that you resend is reopened as a draft, never issued automatically.

## Checkout behaviour

With **Company fields at checkout** on, the classic checkout gets an "I am buying as a company" checkbox. Ticking it reveals a **Tax number** field and a **Company name** field.

- The number is checked locally first (format `12345678-1-23` and the check digit). A malformed Hungarian tax number blocks the order with "The tax number is not valid. Check the digits (format 12345678-1-23)."
- A locally valid Hungarian number is looked up (after a short pause of about 0.6 s) through your shop, never directly from the browser, in the tax-authority register via InvoHub.
- **Companies only:** when the register says the taxpayer is a company (organization), the **company name, postcode, city and street address** are filled in for the shopper, who can still edit them. For a sole proprietor (**egyéni vállalkozó**) and any other taxpayer type, InvoHub only confirms that the number is valid; nothing is filled in and the shopper types the details ("Tax number is valid. Please fill in the company details.").
- If the register cannot find the number or is unavailable, the shopper sees a hint and **can still place the order**. The order then reaches InvoHub as a draft for review.
- A foreign tax number (starts with a letter pair other than `HU`) is not looked up: "Foreign company: please fill in the details." A bare `HU` plus eight digits asks for the full number.
- Lookups are throttled: 10 per visitor per 10 minutes and 20 per minute shop-wide. Over the limit the shopper just sees the "register not available" hint.
- **Block checkout:** the company checkbox and tax number are registered as additional checkout fields, but there is **no live lookup and no auto-fill**; the number is only format-checked when the order is placed. This part has not yet been verified against a real WooCommerce test installation, so test it on your own shop before relying on it.

The company name is saved as the billing company; the tax number is saved on the order (an EU VAT number such as `HU12345678` or a foreign number is stored as an EU VAT number).

## Drafts only, and the review list

At launch **every webshop order arrives in InvoHub as a draft**; automatic issuing is switched off on the server side. The plugin therefore normally ends in the state **Draft, waiting for review**, with an order note "InvoHub: draft created, waiting for review".

1. In InvoHub open **Számlák → Webshopból érkezett, ellenőrizendő** (navigation label **Webshop rendelések**).
2. Each draft shows why it needs a look (for example *Jóváhagyás szükséges*, *Hiányzó cím*, *Ismeretlen ÁFA*, *Adószám nem ellenőrizhető*, *EU magánszemély · OSS*). Blocking reasons must be fixed with **Szerkesztés** first.
3. Press **Kiállítás** to issue the invoice (it gets its number and is finalized as usual) or **Elvetés** to delete the draft. Discarding does not affect the order in WooCommerce.

About once an hour the plugin checks drafts younger than 30 days (up to 20 per run) and updates the order when you have issued or discarded them in InvoHub: the order note then shows "InvoHub: invoice issued - <number>" or "InvoHub: the draft was discarded".

Customers: once an invoice is issued, the PDF link in the e-mail and under My account works for the order owner or whoever has the order key. While the order is queued or sent, My account shows "The shop will issue it soon". Drafts show no link.

## Refunds and "Sztornó szükséges"

The plugin **reports** refunds and cancellations to InvoHub; it never creates a storno (credit invoice) or a correction. Orders that InvoHub never received are not reported.

- A refund or a cancellation is queued in the background and sent with its amount, currency and reason text. A cancelled or fully refunded order that InvoHub never received is never sent as an invoice (state "Not sent (cancelled or fully refunded)").
- If the invoice is already **issued**, InvoHub creates an in-app notification and lists the order under **Sztornó szükséges** on the webshop review page ("the order was refunded in the shop, the invoice was not stornoed automatically"). You open the invoice and do the storno in InvoHub yourself. The order note in WooCommerce reads "InvoHub: refund reported - the storno must be done in InvoHub."
- If the order is still a **draft**, it gets a non-blocking *order refunded* flag so you can discard it.
- If the refund reaches InvoHub before the order itself, InvoHub keeps the notice and applies it when the draft is created.
- Sending the same refund twice is harmless. Temporary failures are retried (see Troubleshooting).

## Test mode

Test mode is **on by default** for new installs; a yellow notice on the settings page reminds you. In test mode InvoHub performs a **dry run**: it checks the order and answers what would happen, but creates **no draft, no invoice and uses no invoice number**, and sends nothing to NAV. The order note reads "InvoHub: test mode - dry run only, no invoice was created" and the order state becomes "Sent". Refund reports are acknowledged and not stored. The connection card in InvoHub shows "Teszt módban".

Keep test mode on until the test orders look right, then switch it off. Orders that were only dry-run in test mode are not invoiced later automatically; use **Resend to InvoHub** on the order (with test mode off) to create the draft.

## Data sent to InvoHub

This matches the plugin's `readme.txt` ("External services"). The plugin connects to InvoHub (default `https://app.invohub.hu`) to create invoices.

- **When an order reaches the status you chose**, or when you press the button on an order: order id, number, status, dates (created, paid, completed), currency, totals and total tax, whether prices include tax, the customer note, line items (name, SKU, quantity, amounts, tax rate), coupon codes and amounts, payment method, its title and transaction id, the buyer's first and last name, company name, tax number and EU VAT number, e-mail address, billing and shipping address, your shop address (URL), the plugin version and the test-mode flag.
- **At checkout**, when a shopper enters a Hungarian tax number: the number, to look the company up in the tax-authority register.
- **On a refund or cancellation:** refund id, amount, currency and reason text.
- **"Test connection"** sends only the plugin version and the test-mode flag.
- Requests are authenticated with your API key, sent only in the `Authorization` header. The key is stored in the WordPress options table (not autoloaded) and never shown in full. Invoice PDFs for customers are streamed through your shop and are never written to disk.

Service provider: InvoHub. Terms of service: `TODO(owner)`: terms of service URL. Privacy policy: `TODO(owner)`: privacy policy URL.

## Troubleshooting

**Log tab.** **WooCommerce → InvoHub számlázás → Log** shows the last 100 events (older than 30 days are deleted daily). Columns: time (UTC), order, event (`send`, `refund`, `poll`, `ping`), result (`ok`, `retry`, `failed`, `skipped`), HTTP status, code, attempt. Tax numbers are never logged.

**Retries.** A failed send is retried automatically after 5 minutes, 30 minutes, 2 hours, 12 hours and 24 hours (longer if InvoHub sends a `Retry-After`). Up to five retries are made; when the sixth attempt also fails, the order state becomes **Failed** with an order note; press **Resend to InvoHub** to start again with a fresh retry budget. Sending the same order again never creates a second invoice.

| Symptom or code | Meaning | What to do |
|---|---|---|
| Red notice "InvoHub: invalid API key or disabled connection. Orders are not being sent." (HTTP 401 or 403) | Wrong, rotated or revoked key, or the connection was disconnected in InvoHub. Not retried. | Create or rotate the key in InvoHub, paste the new one, press Test connection. |
| `noWebshopConnection` | The key does not belong to a webshop connection (for example a normal API key). | Create the key through Settings → Webshop kapcsolatok. |
| `connectionDisabled` | The connection was disconnected ("Bontva"). | Create a new connection. |
| `insufficientScope` | The key lacks the permission for this call. | Use the key generated for the connection. |
| `validationFailed`, `unsupportedSchemaVersion`, `invalidJson` | InvoHub rejected the payload. Not retried; state Failed. | Update the plugin; check the log and the order data (for example a missing currency). |
| `payloadTooLarge` (413) | The order exceeds 256 KB. | Not retried; contact support. |
| `orderInProgress` (409) | The same order is being processed. | Retried automatically. |
| `rateLimited` (429) or HTTP 5xx or network error | Temporary. | Retried automatically. |
| "Could not reach InvoHub" | Hosting blocks outgoing HTTPS, or DNS/TLS trouble. | Check the firewall and that `https://app.invohub.hu` is reachable from the server. |

**Stale queued orders.** An order can stay in **Queued** if background jobs do not run (WP-Cron disabled or blocked, Action Scheduler broken). If an order has been queued for 30 minutes or more and nothing is scheduled for it, its box shows **Resend to InvoHub**. First check that WordPress cron or a real cron job triggers `wp-cron.php`, and look at **WooCommerce → Status → Scheduled Actions** (group `invohub`).

**Other.** An order with state "Sent" and no invoice number was a test-mode dry run. A draft that you issued in InvoHub is picked up within about an hour. If the shop never shows the company auto-fill, check that "Company fields at checkout" is on and that you use the classic checkout.

## Uninstall

Deactivating the plugin only stops the daily log clean-up; data stays. **Deleting** the plugin from the Plugins screen removes all plugin options (including the saved API key), drops the `invohub_log` table and cancels its scheduled actions. Order meta (the `_invohub_*` fields on orders, such as the invoice number and state) is intentionally kept. The invoices and drafts in InvoHub are not touched. To invalidate the key as well, press **Kapcsolat bontása** on the connection in InvoHub (the key stops working immediately; your invoices and drafts stay). A key you defined in `wp-config.php` must be removed from that file by hand.
