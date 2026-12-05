=== InvoHub for WooCommerce ===
Contributors: invohub
Tags: invoice, woocommerce, hungary, nav, szamla
Requires at least: 6.5
Tested up to: 6.7
Requires PHP: 7.4
Requires Plugins: woocommerce
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Sends WooCommerce orders to InvoHub, which issues Hungarian NAV-compliant invoices. Anything uncertain becomes a draft for you to review.

== Description ==

The plugin forwards completed or processing orders to your InvoHub account in the background. InvoHub applies the invoicing rules; the plugin never calculates VAT or numbers invoices. Checkout never waits on InvoHub.

* Test mode (on by default for new installs) only checks the order: no invoice is created and no invoice number is used.
* Orders are sent once; re-sending an order never creates a second invoice.
* Failed sends are retried automatically with increasing delays.
* Compatible with High-Performance Order Storage (HPOS).

This version covers sending, settings and the log. Checkout company fields, customer invoice links and refund notices are not included yet.

== External services ==

This plugin connects to the InvoHub service (default address: https://app.invohub.hu) to create invoices.

**What is sent and when:** when an order reaches the status you chose (Processing or Completed), or when you press "Create invoice" on an order, the plugin sends the order data to InvoHub: order id, number, status, dates (created, paid, completed), currency, totals and total tax, whether prices include tax, the customer note, line items (name, SKU, quantity, amounts, tax rate), coupon codes and amounts, payment method, payment method title and transaction id, the buyer's first and last name, company name, tax number and EU VAT number, e-mail address, billing and shipping address, and your shop address, the plugin version and the test-mode flag. "Test connection" sends only the plugin version and test-mode flag. Requests are authenticated with the API key you enter; the key is stored in your WordPress options table and never shown in full.

**Service provider:** InvoHub. Terms of service: [TODO(owner): terms of service URL - placeholder, to be provided]. Privacy policy: [TODO(owner): privacy policy URL - placeholder, to be provided].

== Installation ==

1. Install and activate WooCommerce, then this plugin.
2. Open WooCommerce > InvoHub invoicing.
3. Paste the API key created in InvoHub and press "Test connection".
4. Keep test mode on until the test orders look right, then turn it off.

Optionally define `INVOHUB_API_KEY` in wp-config.php instead of saving the key in the database. `INVOHUB_API_BASE` can point at a staging InvoHub (https only, or http for localhost and .test hosts); it is not a setting.

== Changelog ==

= 0.1.0 =
* Initial version: settings, background sending with retries, order meta box, log.
