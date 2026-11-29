#!/usr/bin/env node
const supplied = process.argv[2];
if (!supplied) {
  console.error('Usage: node scripts/smoke-deployment.mjs https://your-domain.example');
  process.exit(2);
}
const base = new URL(supplied);
if (base.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(base.hostname)) {
  console.error('Refusing non-HTTPS production URL.');
  process.exit(2);
}
const checks = [];
async function request(path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(10000), redirect:'error' });
  checks.push({ path, status:response.status, ok:response.ok });
  return response;
}
try {
  const healthResponse = await request('/healthz');
  if (!healthResponse.ok) throw new Error(`/healthz returned HTTP ${healthResponse.status}`);
  const health = await healthResponse.json();
  if (health.ok !== true || health.database !== 'connected') throw new Error('Database health check is not ready.');
  if (health.rateLimitStore !== 'connected') throw new Error('Shared rate-limit store is not ready; production requires Valkey.');
  for (const feature of ['auth','llm','transcription','piiEncryption']) {
    if (health.features?.[feature] !== true) throw new Error(`Core deployment feature is not configured: ${feature}`);
  }
  const configResponse = await request('/config.js');
  if (!configResponse.ok) throw new Error(`/config.js returned HTTP ${configResponse.status}`);
  const config = await configResponse.text();
  if (!config.includes('supabaseUrl') || !config.includes('supabaseAnonKey')) throw new Error('Public auth configuration is missing.');
  if (/OPENAI_API_KEY|SARVAM_API_KEY|RAZORPAY_KEY_SECRET|WHATSAPP_ACCESS_TOKEN|service_role/i.test(config)) throw new Error('A server-only credential marker appeared in the public config response.');
  const indexResponse = await request('/');
  if (!indexResponse.ok || !(indexResponse.headers.get('content-type') || '').includes('text/html')) throw new Error('Frontend document is not being served as HTML.');
  const result = {
    ok:true,
    checks,
    optionalIntegrations:{razorpay:Boolean(health.features?.payments),whatsapp:Boolean(health.features?.whatsapp)},
    note:'HTTP smoke checks only. This does not test sign-in, database row-level policies, provider transactions, speech accuracy, or backup restore.'
  };
  process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
} catch (error) {
  process.stderr.write(`${JSON.stringify({ok:false,checks,error:error.message},null,2)}\n`);
  process.exit(1);
}
