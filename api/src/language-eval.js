const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

function cleanText(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('und')
    .replace(/[\p{P}\p{S}]/gu, ' ').replace(/\s+/gu, ' ').trim();
}
function tokens(value) { return cleanText(value) ? cleanText(value).split(' ') : []; }
function levenshtein(left, right) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length];
}

export function transcriptErrorCounts(reference, hypothesis) {
  const referenceWords = tokens(reference);
  const hypothesisWords = tokens(hypothesis);
  const referenceChars = [...graphemes.segment(cleanText(reference))].map(item => item.segment);
  const hypothesisChars = [...graphemes.segment(cleanText(hypothesis))].map(item => item.segment);
  return {
    wordErrors: levenshtein(referenceWords, hypothesisWords),
    referenceWords: referenceWords.length,
    characterErrors: levenshtein(referenceChars, hypothesisChars),
    referenceCharacters: referenceChars.length,
    exact: cleanText(reference) === cleanText(hypothesis)
  };
}

function sameName(a, b) { return cleanText(a) === cleanText(b); }
function sameOptional(a, b) { return (a ?? null) === (b ?? null); }

export function evaluateLanguageRecords(records) {
  if (!Array.isArray(records) || records.length === 0) throw new Error('At least one evaluation record is required.');
  const groups = new Map();
  for (const record of records) {
    if (!record?.language || !record.referenceTranscript || typeof record.transcript !== 'string') {
      throw new Error('Each record requires language, referenceTranscript and transcript.');
    }
    const errors = transcriptErrorCounts(record.referenceTranscript, record.transcript);
    const expected = record.expected || {};
    const actual = record.actual || {};
    const isTransaction = expected.kind === 'transaction';
    const metric = groups.get(record.language) || {
      language: record.language, samples: 0, wordErrors: 0, referenceWords: 0,
      characterErrors: 0, referenceCharacters: 0, transcriptExact: 0,
      intentExact: 0, amountSamples: 0, amountExact: 0, customerSamples: 0, customerExact: 0, paymentMethodSamples: 0, paymentMethodExact: 0
    };
    metric.samples += 1;
    metric.wordErrors += errors.wordErrors;
    metric.referenceWords += errors.referenceWords;
    metric.characterErrors += errors.characterErrors;
    metric.referenceCharacters += errors.referenceCharacters;
    metric.transcriptExact += Number(errors.exact);
    metric.intentExact += Number(expected.kind === actual.kind && sameOptional(expected.action, actual.action) && sameOptional(expected.query, actual.query));
    if (isTransaction) {
      metric.amountSamples += 1;
      metric.amountExact += Number(Number(expected.amount) === Number(actual.amount));
      if (expected.paymentMethod !== undefined && expected.paymentMethod !== null) {
        metric.paymentMethodSamples += 1;
        metric.paymentMethodExact += Number(expected.paymentMethod === actual.paymentMethod);
      }
    }
    if (expected.customerName !== null && expected.customerName !== undefined && String(expected.customerName).length) {
      metric.customerSamples += 1;
      metric.customerExact += Number(sameName(expected.customerName, actual.customerName));
    }
    groups.set(record.language, metric);
  }
  return [...groups.values()].sort((a, b) => a.language.localeCompare(b.language)).map(metric => ({
    language: metric.language,
    samples: metric.samples,
    wer: metric.referenceWords ? metric.wordErrors / metric.referenceWords : 0,
    cer: metric.referenceCharacters ? metric.characterErrors / metric.referenceCharacters : 0,
    transcriptExactRate: metric.transcriptExact / metric.samples,
    intentExactRate: metric.intentExact / metric.samples,
    amountExactRate: metric.amountSamples ? metric.amountExact / metric.amountSamples : null,
    paymentMethodExactRate: metric.paymentMethodSamples ? metric.paymentMethodExact / metric.paymentMethodSamples : null,
    customerExactRate: metric.customerSamples ? metric.customerExact / metric.customerSamples : null,
    counts: {
      wordErrors: metric.wordErrors, referenceWords: metric.referenceWords,
      characterErrors: metric.characterErrors, referenceCharacters: metric.referenceCharacters,
      amountSamples: metric.amountSamples, customerSamples: metric.customerSamples, paymentMethodSamples: metric.paymentMethodSamples
    }
  }));
}
