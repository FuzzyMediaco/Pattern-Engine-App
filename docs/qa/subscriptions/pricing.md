# Subscription pricing and usage evidence

December 2, 2026. Prices and allowances below are monthly USD amounts. Each plan includes one provider. Members use their provider's balance for model calls. Browsers can draft, edit and print on-device without spending on inference.

| Provider and plan | Price | Maximum AI cost | Amount after full AI use | Estimated processing and Billing | Estimated amount after both |
| --- | ---: | ---: | ---: | ---: | ---: |
| Claude Maker | $11.99 | $5.99 | $6.00 | $0.73 | $5.27 (43.9%) |
| Claude Studio | $29.99 | $14.99 | $15.00 | $1.38 | $13.62 (45.4%) |
| Claude Pro | $99.99 | $49.99 | $50.00 | $3.90 | $46.10 (46.1%) |
| OpenAI Maker | $9.99 | $4.99 | $5.00 | $0.66 | $4.34 (43.4%) |
| OpenAI Studio | $24.99 | $12.49 | $12.50 | $1.20 | $11.30 (45.2%) |
| OpenAI Pro | $79.99 | $39.99 | $40.00 | $3.18 | $36.82 (46.0%) |

The owner chose a minimum 50% margin after direct AI usage. The table assumes one undiscounted US domestic card payment and Stripe's published standard processing fee of 2.9% + $0.30 and pay-as-you-go Billing fee of 0.7%. Costs differ for negotiated contracts, currency conversion and international cards. At full AI utilization, the final column shows contribution available for infrastructure, support, refunds, disputes and other costs. Charges, tax and actual profitability must be reconciled separately. [Plan definitions](../../../src/ai/plans.ts) · [Price regression](../../../tests/subscription-pricing.test.ts) · [Stripe pricing](https://stripe.com/pricing) · [Stripe Billing pricing](https://stripe.com/billing/pricing)

The six measured Claude projects cost $0.220626 together for drafting and appearance review. A hosted 42-piece octopus cost $0.047388, a fitted appliance cover cost $0.033864, and a request adding 25 mm to eight arms cost $0.023268. A single real OpenAI cover cost $0.019742. An OpenAI octopus request used $0.062572 before a construction check rejected an impossible inner-arm curve. Rejected designs can consume model tokens. These examples span different briefs, constraints and model stages and cannot establish an expected average or a guaranteed number of patterns per subscription. [Claude measurements](../live-provider-gallery/README.md) · [Billing receipts](../live-provider-gallery/hosted-cloudflare.json) · [Funded OpenAI cover](../garment-studio-release/openai-cover/receipt.json) · [Multimodal and garment trials](../garment-studio-release/README.md)

## Payment and access checks

- Create hosted Checkout Sessions on the server in subscription mode, using the signed-in member and an allowlisted recurring Price ID. Use the customer portal for payment updates and cancellation. Returning to the success URL should refresh status without granting credit. [Stripe subscriptions with Checkout](https://docs.stripe.com/payments/subscriptions) · [Customer portal](https://docs.stripe.com/customer-management/integrate-customer-portal)
- Verify signatures over the exact request bytes before handling a webhook. Match the expected merchant, environment, subscription, customer and product. Persist event identifiers and grant once per paid invoice and billing period. Handle duplicate/out-of-order events and revisit canceled, unpaid, refunded or disputed periods under the release policy. [Stripe subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks) · [Webhook delivery and signing](https://docs.stripe.com/webhooks)
- Reserve against the member, provider, and active paid period before each model invocation, including review or retry. Serialize simultaneous reservations, never release more than the amount held, and preserve a reservation when the provider cannot supply usage. Changing model, refreshing the page or logging into another browser must leave the balance intact. The owner's $50 acceptance-test ledger has a different purpose from purchased memberships. [Existing private-trial accounting](../../../handoffs/2026-12-02-live-ai-design-and-sewing-studio.md)
