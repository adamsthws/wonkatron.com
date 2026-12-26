// Cloudflare's API, for the scripts here.

export const ZONE = 'wonkatron.com';

/** A call to Cloudflare's API, sending JSON or a form; `missing` is returned for a 404 when given. */
export async function api(token, path, { method = 'GET', body, missing } = {}) {
  const form = body instanceof FormData;
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(!form && { 'Content-Type': 'application/json' }),
    },
    body: form ? body : body && JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404 && missing !== undefined) return missing;
  if (response.status === 204) return null; // deleting a ruleset answers with nothing
  const answer = await response.json().catch(() => ({}));
  if (!response.ok || !answer.success) {
    const why = (answer.errors ?? []).map((error) => `${error.message} (${error.code})`).join('; ');
    // IDs stay out of the message: it can reach a public log.
    const where = path.replace(/[0-9a-f]{32}/g, '<id>');
    throw new Error(`Cloudflare, ${method} ${where}: ${why || `HTTP ${response.status}`}`);
  }
  return answer.result;
}
