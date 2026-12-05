export function limitByKey(capacity: number, windowMs: number, maxKeys = 4096) {
  const buckets = new Map<string, { uses: number; until: number }>();
  let sweepAfter = 0;
  return (key: string, now = Date.now()) => {
    if (now >= sweepAfter) {
      for (const [id, bucket] of buckets) if (bucket.until <= now) buckets.delete(id);
      sweepAfter = now + Math.min(windowMs, 60_000);
    }
    const bucket = buckets.get(key);
    if (bucket && bucket.until > now) {
      if (bucket.uses >= capacity) return false;
      bucket.uses++;
      return true;
    }
    if (!bucket && buckets.size >= maxKeys) return false;
    buckets.set(key, { uses: 1, until: now + windowMs });
    return true;
  };
}

export function textAllowed(text: string, links = true) {
  const normalized = text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
  return !/(\S)\1{15,}/u.test(normalized) &&
    !/\b(?:kill yourself|kys|go die|i will kill you)\b/u.test(normalized) &&
    (links || !/(?:https?:\/\/|www\.)/iu.test(normalized));
}

export function normalizeNote(text: string) {
  return text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\p{So}]+/gu, ' ').trim();
}

export function guestNoteAllowed(text: string) {
  const readable = text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
  const normalized = normalizeNote(text);
  const comparable = normalized.replace(/[013457]/g, digit => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' })[Number(digit)] ?? digit);
  const words = normalized.split(' ');
  const joined = comparable.split(' ').map(word => word.length === 1 ? word : ` ${word} `).join('').trim();
  const domain = /(?:\b[a-z][a-z\d+.-]*\s*:\s*\/\s*\/|\bwww\s*[.[(]|[\p{L}\d-]+(?:\.|\s*(?:\[\.\]|\(dot\))\s*)\p{L}{2,24}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b)/u;
  const slur = /(?:^|\s)(?:nigg(?:er|a)s?|fagg?ots?|kikes?|chinks?|spics?|trann(?:y|ies)|wetbacks?)(?:\s|$)/u;
  return !!normalized && textAllowed(readable, false) &&
    !domain.test(readable.replace(/\b(?:node\.js|socket\.io)\b/g, '')) &&
    !slur.test(comparable) && !slur.test(joined) &&
    !/(\S)\1{7,}/u.test(readable) &&
    !/^(.{3,})(?: \1)+$/u.test(normalized) &&
    !(words.length >= 4 && new Set(words).size <= Math.floor(words.length / 3));
}
