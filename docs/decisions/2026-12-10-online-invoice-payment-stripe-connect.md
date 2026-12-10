# Online invoice payment by card: Stripe Connect (direct charges)

Date: 2026-12-10 · Status: implemented behind configuration (sandbox)

## Context

The owner asked whether InvoHub users can let *their own customers* pay
issued invoices online by card through Stripe, and compared Stripe with
Barion. The money must go to the issuing user, not to InvoHub.

## Decision

- **Stripe Connect, one connected account per InvoHub account**, created with
  Standard-account controller settings (`fees.payer = account`,
  `losses.payments = stripe`, full Stripe dashboard). Onboarding/KYC runs on
  Stripe's hosted Account Link page.
- **Direct charges**: every Checkout Session is created *on the connected
  account* (`Stripe-Account` header). The issuer is the merchant of record,
  pays Stripe's fee and receives the payout. InvoHub sets **no application
  fee** and never holds the funds.
- **Public pay page** `/pay?token=…` (43-char random token, stored in
  `invoice.pay_token`, created on first use). It shows seller, invoice
  number, due date and the outstanding amount only. The amount is always
  computed server-side from the stored invoice (total minus recorded payments).
- **Webhook** `/api/stripe/connect-webhook` (separate Connect destination,
  `STRIPE_CONNECT_WEBHOOK_SECRET`). An invoice is marked paid
  (`paymentMethod = card`) only when the session is one we created, it came
  from the same connected account, `payment_status = paid`, and amount and
  currency match. Settlement and the invoice update run in one transaction
  under the invoice row lock, exactly once. Idempotent via `stripe_event`.
- Pay links go into invoice e-mails and payment reminders (`{{paymentLink}}`)
  only when the issuer's account can take charges, the issuer has the switch
  on, and the invoice is payable (issued, not paid/cancelled, not storno/
  helyesbítő, supported currency).
- Feature is **off** unless both `STRIPE_SECRET_KEY` and
  `STRIPE_CONNECT_WEBHOOK_SECRET` are set.

## Not in this slice

- Barion as a second provider (separate PR).
- Pay link / QR printed on the PDF.
- Refunds from InvoHub (issuers refund in their own Stripe dashboard;
  InvoHub does not reverse the recorded payment automatically).

## Owner setup (Stripe sandbox)

1. Stripe dashboard › Connect: complete the platform profile (enables
   creating connected accounts).
2. Developers › Webhooks › Add destination › **Connected accounts** →
   `https://app.invohub.hu/api/stripe/connect-webhook`, events:
   `account.updated`, `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`.
3. Put its signing secret in Vercel as `STRIPE_CONNECT_WEBHOOK_SECRET`.
4. Deploy + apply migration `0033_online-payments` (additive).
