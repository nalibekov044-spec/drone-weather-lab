// 0.9.7: one way to report errors. A UserError carries a message meant for the user (a missing step, a value out of
// range). Anything else is a bug or an outside failure: it is logged with its stack and shown with its own message,
// instead of being hidden behind a generic hint.
export class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
    this.user = true;
  }
}

export function describeError(error, what) {
  if (error?.user) return error.message;
  console.error(error);
  const detail = error?.message ? String(error.message).slice(0, 160) : '';
  return detail ? `${what}: ${detail}` : what;
}

// Network, HTTP and format failures of a JSON request, told apart.
export async function fetchJson(url) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw Object.assign(new Error(error?.message || 'network'), { kind: 'network' });
  }
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { kind: 'http', status: response.status });
  try {
    return await response.json();
  } catch (error) {
    throw Object.assign(new Error(error?.message || 'format'), { kind: 'format' });
  }
}
