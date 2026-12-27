// The public address PG1 gives out in its answers. PG1_PUBLIC_URL sets it on
// a host other than the original one (an https origin, no path); anything
// else is ignored, so a typo can never put a wrong link in a signed answer.
export const DEFAULT_SITE_URL = 'https://pg1-ai-agent.vercel.app';

export function resolveSiteUrl(value) {
  const v = String(value || '').trim().replace(/\/+$/, '');
  if (!v) return DEFAULT_SITE_URL;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.origin === v ? u.origin : DEFAULT_SITE_URL;
  } catch (e) {
    return DEFAULT_SITE_URL;
  }
}

export const SITE_ORIGIN = resolveSiteUrl(process.env.PG1_PUBLIC_URL);
export const SITE_HOST = new URL(SITE_ORIGIN).host;
