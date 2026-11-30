export const SUPPORTED_LANGUAGES = new Set(['unknown', 'hi-IN', 'en-IN', 'mr-IN', 'bn-IN', 'ta-IN', 'gu-IN']);

export async function transcribeWithSarvam(file, languageCode = 'unknown') {
  const key = process.env.SARVAM_API_KEY;
  if (!key) {
    const error = new Error('Dedicated transcription is not configured. The browser fallback can still be used.');
    error.status = 503;
    throw error;
  }
  if (!file || !file.buffer || file.buffer.length === 0) {
    const error = new Error('Recorded audio is empty. Please record again or type the command.');
    error.status = 400;
    throw error;
  }
  const requestedLanguage = String(languageCode || 'unknown').trim() || 'unknown';
  const languageFallback = !SUPPORTED_LANGUAGES.has(requestedLanguage);
  const language = languageFallback ? 'unknown' : requestedLanguage;

  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype || 'audio/webm' }), file.originalname || 'voice-command.webm');
  form.append('model', process.env.SARVAM_STT_MODEL || 'saaras:v4');
  form.append('language_code', language);
  form.append('mode', 'transcribe');

  let response;
  try {
    response = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: form,
      signal: AbortSignal.timeout(30_000)
    });
  } catch (cause) {
    const isTimeout = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
    const error = new Error(
      isTimeout
        ? 'Transcription timed out. Please try a shorter recording or type the command.'
        : 'Could not reach the transcription provider. Please check connectivity or type the command.'
    );
    error.status = isTimeout ? 504 : 502;
    throw error;
  }

  if (!response.ok) {
    const error = new Error(`Transcription provider returned HTTP ${response.status}.`);
    error.status = response.status === 429 ? 503 : 502;
    throw error;
  }

  let result;
  try {
    result = await response.json();
  } catch {
    const error = new Error('Transcription provider returned an unreadable response. Please try again.');
    error.status = 502;
    throw error;
  }

  if (!result || typeof result !== 'object') {
    const error = new Error('Transcription provider returned an unexpected response format.');
    error.status = 502;
    throw error;
  }

  const transcript = String(result.transcript || '').normalize('NFKC').trim();
  if (!transcript || transcript.length > 1000) {
    const error = new Error('No usable words were detected. Please try again or type the command.');
    error.status = 422;
    throw error;
  }

  return {
    transcript,
    languageCode: result.language_code || language,
    languageProbability: Number.isFinite(Number(result.language_probability)) ? Number(result.language_probability) : null,
    languageFallback,
    requestId: result.request_id || null,
    provider: 'sarvam-saaras'
  };
}
