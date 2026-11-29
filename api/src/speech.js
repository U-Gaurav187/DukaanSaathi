const SUPPORTED_LANGUAGES = new Set(['unknown','hi-IN','en-IN','mr-IN','bn-IN','ta-IN','gu-IN']);

export async function transcribeWithSarvam(file, languageCode = 'unknown') {
  const key = process.env.SARVAM_API_KEY;
  if (!key) {
    const error = new Error('Dedicated transcription is not configured. The browser fallback can still be used.');
    error.status = 503;
    throw error;
  }
  const language = SUPPORTED_LANGUAGES.has(languageCode) ? languageCode : 'unknown';
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype }), file.originalname || 'voice-command.webm');
  form.append('model', process.env.SARVAM_STT_MODEL || 'saaras:v4');
  form.append('language_code', language);
  form.append('mode', 'transcribe');
  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST', headers: { 'api-subscription-key': key }, body: form,
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) {
    const error = new Error(`Transcription provider returned HTTP ${response.status}.`);
    error.status = response.status === 429 ? 503 : 502;
    throw error;
  }
  const result = await response.json();
  const transcript = String(result.transcript || '').normalize('NFKC').trim();
  if (!transcript || transcript.length > 1000) {
    const error = new Error('No usable words were detected. Please try again or type the command.');
    error.status = 422;
    throw error;
  }
  return {
    transcript, languageCode: result.language_code || language,
    languageProbability: Number.isFinite(Number(result.language_probability)) ? Number(result.language_probability) : null,
    requestId: result.request_id || null, provider: 'sarvam-saaras'
  };
}
