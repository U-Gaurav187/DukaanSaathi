# Security policy

## Reporting

Do not disclose security vulnerabilities in public issues. For a private development repository, contact the repository owner through the private channel they designate. Do not include real customer data, API credentials, encryption keys, or production database dumps in a report.

## Deployment minimums

- Never commit `.env`, provider credentials, Supabase service-role keys, database passwords, or `DATA_ENCRYPTION_KEY`.
- Use HTTPS, encrypted VPS volumes, encrypted off-site backups, and a strict host firewall.
- Keep PostgreSQL and Valkey private; do not publish ports 5432 or 6379. Use a strong, unique `VALKEY_PASSWORD`.
- Use separate database logins for the application, webhook handler, and reminder worker.
- Keep Supabase Auth email verification enabled and restrict redirect URLs to the production origin.
- Use Razorpay test credentials first; verify webhooks with the configured secret.
- Send WhatsApp reminders only to customers with recorded opt-in.
- Use the shared Valkey rate-limit store in production; the in-memory limiter is only for local development. If Valkey is unavailable, production fails closed.
- Test tenant isolation with independent accounts and shops before loading real data.
- Restore a backup into an isolated database before declaring backups usable.
- Rotate credentials immediately if any secret is exposed; removing the file from the latest commit does not remove it from Git history.

## Known limitations

This project is not a certified accounting or GST-invoicing system. Audio is sent to the configured transcription provider; browser recognition may use a browser speech service. IndexedDB data is not application-encrypted. Only selected business changes are audited, and the audit table is not tamper-proof. Security controls have not received an independent penetration test or formal audit.
