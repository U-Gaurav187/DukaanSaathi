# DukaanSaathi full-feature demo run-through

Use a fresh browser profile or the resettable demo workspace. This script demonstrates the product areas in the current build; do not use real customer details or credentials in a public recording.

## Suggested 2–3 minute walkthrough

1. **Dashboard and voice ledger:** show today's sales, outstanding udhaar, collections, expenses and follow-up/low-stock panels. Enter a sale, an udhaar for a named customer and a collection. Then say `2 kg Basmati rice becha` to create an itemised POS sale from the catalogue; show that stock falls only after review/confirmation. Show the spoken answer for a ledger query and use Speak shop summary.
2. **Customers:** open a customer, show balance and chronological history, record a partial payment and rename the customer. Explain that phone/WhatsApp opt-in is saved only in the authenticated encrypted shop workspace.
3. **POS billing:** search a product by name or SKU, scan a barcode (camera where supported or keyboard-wedge scanner), add quantities, apply discount, enter a partial payment and create a bill with balance due. Print the receipt.
4. **Inventory and purchases:** add or edit a product, set cost/sell price and reorder level, record a supplier purchase, make a stock adjustment and show the low-stock alert and ask `What should I reorder?` to hear the 30-day velocity / 7-day-cover estimate. Archive a discontinued product and show that historical bills remain.
5. **Expenses and reports:** record rent/utilities/transport, then show the 7/30/90-day and monthly report, sales trend, top items, expense breakdown and payment mix. Explain that gross profit is an estimate for itemised POS bills only.
6. **Data and team controls:** export JSON and CSV, show shop profile and invite controls. In a staging account, show the difference between owner/manager/staff access.
7. **Offline:** in staging, disconnect the network, record a permitted write and show its device-local queued preview. Reconnect and show sync/conflict state. Do not claim guaranteed background delivery when the browser is closed.
8. **Integrations and languages:** show speech language options and the privacy disclosure. Use provider test credentials for Razorpay/WhatsApp only; never use live payments in a public demo. Native-speaker tests should be shown as pending until completed and scored.

## Demo safety

- Never display `.env`, provider keys, auth tokens, real phone numbers, live payment links or production ledger data.
- Browser demo mode uses synthetic seeded data and a limited local parser. Full server-side LLM intent parsing and dedicated Sarvam transcription require a configured authenticated staging shop and live provider keys.
- Printable receipts are not GST tax invoices.


**Bundled clip note:** the bundled 84-second MP4 is an earlier voice-ledger preview; it does not demonstrate the complete POS, inventory, reports, account or integration scope in this release. Record a fresh end-to-end video using this script before submitting a full-feature product claim.
