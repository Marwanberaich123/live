import * as THREE from 'three';
import type { PrinterEvent } from '../types/events';

const avatarImageCache = new Map<string, HTMLImageElement | null>();

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function getProxyUrl(url?: string): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return url;
  if (url.startsWith('https://')) {
    return `/api/avatar-proxy?url=${encodeURIComponent(url)}`;
  }
  return null;
}

export async function loadAvatarImage(url?: string): Promise<HTMLImageElement | null> {
  const proxied = getProxyUrl(url);
  if (!proxied) return null;

  if (avatarImageCache.has(proxied)) {
    return avatarImageCache.get(proxied) ?? null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => {
      avatarImageCache.set(proxied, null);
      resolve(null);
    }, 3500);

    img.onload = () => {
      clearTimeout(timeout);
      avatarImageCache.set(proxied, img);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timeout);
      avatarImageCache.set(proxied, null);
      resolve(null);
    };
    img.src = proxied;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines.length ? lines : [''];
}

function getAccentPalette(event: PrinterEvent) {
  if (event.type === 'GIFT' && event.gift?.isRare) {
    return {
      bgTop: '#16120a',
      bgBottom: '#231a08',
      paperText: '#fef3c7',
      subText: '#fcd34d',
      accent: '#f59e0b',
      accentSecondary: '#fef08a',
      badgeBg: '#f59e0b',
      badgeText: '#09090b',
      labelAr: 'هدية نادرة',
      labelEn: 'RARE GIFT',
      isDarkCard: true,
    };
  }

  switch (event.type) {
    case 'GIFT':
      return {
        bgTop: '#fff7f8',
        bgBottom: '#fff1f4',
        paperText: '#0f172a',
        subText: '#64748b',
        accent: '#fe2c55',
        accentSecondary: '#fb7185',
        badgeBg: '#fe2c55',
        badgeText: '#ffffff',
        labelAr: 'هدية بث',
        labelEn: 'LIVE GIFT',
        isDarkCard: false,
      };
    case 'FOLLOW':
      return {
        bgTop: '#f3fdf9',
        bgBottom: '#ecfdf5',
        paperText: '#0f172a',
        subText: '#475569',
        accent: '#10b981',
        accentSecondary: '#34d399',
        badgeBg: '#10b981',
        badgeText: '#ffffff',
        labelAr: 'متابع جديد',
        labelEn: 'NEW FOLLOWER',
        isDarkCard: false,
      };
    case 'SHARE':
      return {
        bgTop: '#f4f8ff',
        bgBottom: '#eef4ff',
        paperText: '#0f172a',
        subText: '#475569',
        accent: '#3b82f6',
        accentSecondary: '#60a5fa',
        badgeBg: '#2563eb',
        badgeText: '#ffffff',
        labelAr: 'مشاركة البث',
        labelEn: 'STREAM SHARE',
        isDarkCard: false,
      };
    case 'LIKE':
      return {
        bgTop: '#fff5f7',
        bgBottom: '#ffe4e8',
        paperText: '#0f172a',
        subText: '#64748b',
        accent: '#e11d48',
        accentSecondary: '#fb7185',
        badgeBg: '#e11d48',
        badgeText: '#ffffff',
        labelAr: 'إعجاب بالبث',
        labelEn: 'LIKE BURST',
        isDarkCard: false,
      };
    case 'COMMENT':
    default:
      return {
        bgTop: '#f8fafc',
        bgBottom: '#f1f5f9',
        paperText: '#0f172a',
        subText: '#475569',
        accent: '#0891b2',
        accentSecondary: '#25f4ee',
        badgeBg: '#0f172a',
        badgeText: '#25f4ee',
        labelAr: 'تعليق جديد',
        labelEn: 'COMMENT',
        isDarkCard: false,
      };
  }
}

export async function createEventPaperTexture(
  event: PrinterEvent,
  serialNumber: number,
  maxAnisotropy: number
): Promise<THREE.CanvasTexture> {
  const [avatarImg, giftImg] = await Promise.all([
    loadAvatarImage(event.user.avatarUrl),
    event.gift?.giftImageUrl ? loadAvatarImage(event.gift.giftImageUrl) : Promise.resolve(null),
  ]);

  const width = 512;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const palette = getAccentPalette(event);

  // Paper base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle thermal paper grain lines
  ctx.fillStyle = palette.isDarkCard
    ? 'rgba(255, 215, 100, 0.03)'
    : 'rgba(15, 23, 42, 0.025)';
  for (let y = 16; y < height; y += 6) {
    ctx.fillRect(0, y, width, 1);
  }

  // Outer frame border
  ctx.strokeStyle = palette.isDarkCard
    ? 'rgba(245, 158, 11, 0.7)'
    : 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = palette.isDarkCard ? 6 : 3;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  // Top color header bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(14, 14, width - 28, 16);

  // Header brand + serial
  ctx.fillStyle = palette.subText;
  ctx.font = '700 18px "Chakra Petch", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`#${String(serialNumber).padStart(4, '0')}`, 32, 58);

  ctx.textAlign = 'right';
  ctx.fillText('TIKTOK LIVE 3D', width - 32, 58);

  // Event Badge
  ctx.fillStyle = palette.badgeBg;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 140, 76, 280, 44, 8);
  ctx.fill();

  ctx.fillStyle = palette.badgeText;
  ctx.textAlign = 'center';
  ctx.font = '700 22px "Cairo", sans-serif';
  ctx.fillText(`${palette.labelAr} · ${palette.labelEn}`, width / 2, 105);

  // Avatar circle
  const avatarX = width / 2;
  const avatarY = 200;
  const avatarR = 58;

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, avatarR + 5, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
  ctx.clip();

  if (avatarImg) {
    ctx.drawImage(
      avatarImg,
      avatarX - avatarR,
      avatarY - avatarR,
      avatarR * 2,
      avatarR * 2
    );
  } else {
    const avatarGrad = ctx.createLinearGradient(
      avatarX - avatarR,
      avatarY - avatarR,
      avatarX + avatarR,
      avatarY + avatarR
    );
    avatarGrad.addColorStop(0, palette.accent);
    avatarGrad.addColorStop(1, palette.accentSecondary);
    ctx.fillStyle = avatarGrad;
    ctx.fillRect(avatarX - avatarR, avatarY - avatarR, avatarR * 2, avatarR * 2);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 44px "Cairo", "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (event.user.nickname || event.user.uniqueId || 'T')
      .trim()
      .charAt(0)
      .toUpperCase();
    ctx.fillText(initial, avatarX, avatarY + 2);
  }
  ctx.restore();

  // User Display Name & Handle
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.paperText;
  ctx.font = '800 28px "Cairo", sans-serif';
  const nick =
    event.user.nickname.length > 22
      ? `${event.user.nickname.slice(0, 21)}…`
      : event.user.nickname;
  ctx.fillText(nick, width / 2, 294);

  ctx.fillStyle = palette.subText;
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText(`@${event.user.uniqueId}`, width / 2, 326);

  // Dashed thermal divider
  ctx.save();
  ctx.strokeStyle = palette.isDarkCard
    ? 'rgba(245, 158, 11, 0.45)'
    : 'rgba(15, 23, 42, 0.18)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(36, 350);
  ctx.lineTo(width - 36, 350);
  ctx.stroke();
  ctx.restore();

  // Body content by event type
  if (event.type === 'COMMENT') {
    const text = event.comment || '';
    const isAr = containsArabic(text);
    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.paperText;
    ctx.font = '700 27px "Cairo", sans-serif';
    const lines = wrapText(ctx, text, width - 76, 4);
    const startY = 402 + (4 - lines.length) * 14;
    lines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, startY + idx * 38);
    });
    ctx.direction = 'inherit';
  } else if (event.type === 'GIFT' && event.gift) {
    if (giftImg) {
      ctx.drawImage(giftImg, width / 2 - 36, 362, 72, 72);
    }
    const yBase = giftImg ? 464 : 418;
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.paperText;
    ctx.font = '800 32px "Cairo", sans-serif';
    ctx.fillText(event.gift.giftName, width / 2, yBase);

    ctx.fillStyle = palette.accent;
    ctx.font = '800 44px "Chakra Petch", monospace';
    ctx.fillText(`×${event.gift.repeatCount}`, width / 2, yBase + 52);

    ctx.fillStyle = palette.subText;
    ctx.font = '600 19px "Cairo", monospace';
    ctx.fillText(
      `القيمة: ${event.gift.totalDiamonds.toLocaleString()} 💎`,
      width / 2,
      yBase + 88
    );
  } else if (event.type === 'FOLLOW') {
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.paperText;
    ctx.font = '800 30px "Cairo", sans-serif';
    ctx.fillText('أهلاً بك في العائلة!', width / 2, 415);
    ctx.fillStyle = palette.subText;
    ctx.font = '600 22px "Cairo", sans-serif';
    ctx.fillText('شكراً لمتابعتك البث المباشر', width / 2, 456);
    ctx.font = '700 20px "Chakra Petch", sans-serif';
    ctx.fillStyle = palette.accent;
    ctx.fillText('WELCOME TO THE STREAM', width / 2, 496);
  } else if (event.type === 'SHARE') {
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.paperText;
    ctx.font = '800 30px "Cairo", sans-serif';
    ctx.fillText('شكراً على المشاركة!', width / 2, 415);
    ctx.fillStyle = palette.subText;
    ctx.font = '600 22px "Cairo", sans-serif';
    ctx.fillText('ساهمت في وصول البث للجميع', width / 2, 456);
    ctx.font = '700 20px "Chakra Petch", sans-serif';
    ctx.fillStyle = palette.accent;
    ctx.fillText('THANK YOU FOR SHARING', width / 2, 496);
  } else if (event.type === 'LIKE') {
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.accent;
    ctx.font = '800 40px "Chakra Petch", monospace';
    ctx.fillText(`+${event.like?.likeCount ?? 1} ♥`, width / 2, 425);
    ctx.fillStyle = palette.paperText;
    ctx.font = '700 24px "Cairo", sans-serif';
    ctx.fillText('شكراً على دعمك بالإعجابات', width / 2, 472);
  }

  // Bottom thermal barcode & timestamp
  const timeStr = new Date(event.timestamp).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  ctx.fillStyle = palette.isDarkCard
    ? 'rgba(254, 243, 199, 0.7)'
    : 'rgba(15, 23, 42, 0.72)';
  let bx = 42;
  let seed = serialNumber * 73 + event.timestamp;
  while (bx < width - 48) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const barW = (seed % 4) + 2;
    const gap = ((seed >> 4) % 4) + 2;
    ctx.fillRect(bx, height - 66, barW, 24);
    bx += barW + gap;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = palette.subText;
  ctx.font = '600 15px "JetBrains Mono", monospace';
  ctx.fillText(timeStr, 42, height - 26);

  ctx.textAlign = 'right';
  ctx.fillText(event.source === 'DEMO' ? 'DEMO PRINT' : 'LIVE VERIFIED', width - 42, height - 26);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, maxAnisotropy || 4);
  texture.needsUpdate = true;
  return texture;
}

export function createContinuousRollTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 512);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 32) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(240, y);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.font = '700 14px "Chakra Petch", monospace';
  ctx.textAlign = 'center';
  for (let y = 20; y < 512; y += 64) {
    ctx.fillText('TIKTOK LIVE THERMAL FEED', 128, y);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createChassisPanelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#25f4ee';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 34px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TIKTOK LIVE 3D PRINTER', 256, 64);

  ctx.fillStyle = '#fe2c55';
  ctx.font = '600 17px "JetBrains Mono", monospace';
  ctx.fillText('SERIES-X9 · REALTIME THERMAL EXTRUDER', 256, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
