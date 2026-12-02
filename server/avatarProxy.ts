import type { Request, Response } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_HOST_SUFFIXES = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'ibytedtos.com',
  'byteimg.com',
  'muscdn.com',
  'ttwstatic.com',
];

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2MB cap

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

function isAllowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || net.isIP(lower) !== 0) return false;
  return ALLOWED_HOST_SUFFIXES.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`)
  );
}

export async function handleAvatarProxy(req: Request, res: Response): Promise<void> {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || rawUrl.length > 1200) {
    res.status(400).json({ error: 'Invalid avatar URL parameter' });
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).json({ error: 'Malformed URL' });
    return;
  }

  if (parsed.protocol !== 'https:' || !isAllowedHost(parsed.hostname)) {
    res.status(403).json({ error: 'Host not permitted for avatar proxy' });
    return;
  }

  try {
    const resolved = await dns.lookup(parsed.hostname, { all: true });
    if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
      res.status(403).json({ error: 'Blocked private network resolution' });
      return;
    }
  } catch {
    res.status(502).json({ error: 'Failed to resolve avatar host' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
      },
    });

    if (!upstream.ok) {
      res.status(502).json({ error: 'Upstream avatar fetch failed' });
      return;
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) {
      res.status(415).json({ error: 'Upstream content is not an image' });
      return;
    }

    const arrayBuf = await upstream.arrayBuffer();
    if (arrayBuf.byteLength > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: 'Avatar image too large' });
      return;
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.send(Buffer.from(arrayBuf));
  } catch {
    res.status(504).json({ error: 'Avatar proxy request timed out' });
  } finally {
    clearTimeout(timer);
  }
}
