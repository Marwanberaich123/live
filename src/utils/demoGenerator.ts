import type { EventType, PrinterEvent } from '../types/events';

const DEMO_USERS = [
  { uniqueId: 'sara.designs', nickname: 'سارة للتصميم' },
  { uniqueId: 'omar_gaming', nickname: 'عمر جيمينج' },
  { uniqueId: 'noura.vibes', nickname: 'نورة ✨' },
  { uniqueId: 'khalid.tech', nickname: 'خالد تك' },
  { uniqueId: 'layla_art', nickname: 'ليلى آرت' },
  { uniqueId: 'youssef.live', nickname: 'يوسف لايف' },
];

const DEMO_COMMENTS = [
  'أفخم طابعة ثلاثية الأبعاد في البث المباشر!',
  'اطبع اسمي بليز 🔥🔥',
  'التصميم الأسطوري ما شاء الله',
  'Hello from Dubai! Love this 3D printer setup!',
  'ممكن تطبع تعليقي على الورقة؟ 😍',
  'جودة رهيبة وحركة الرأس واقعية جداً',
];

const STANDARD_GIFTS = [
  { giftId: 5655, giftName: 'Rose', diamondCount: 1 },
  { giftId: 5269, giftName: 'TikTok', diamondCount: 1 },
  { giftId: 5487, giftName: 'Finger Heart', diamondCount: 5 },
  { giftId: 6064, giftName: 'GG', diamondCount: 1 },
  { giftId: 5879, giftName: 'Doughnut', diamondCount: 30 },
];

const RARE_GIFTS = [
  { giftId: 6369, giftName: 'Galaxy', diamondCount: 1000 },
  { giftId: 7121, giftName: 'Lion', diamondCount: 29999 },
  { giftId: 6532, giftName: 'Sports Car', diamondCount: 7000 },
  { giftId: 6267, giftName: 'Whale Diving', diamondCount: 2150 },
];

let demoCounter = 0;

export function createDemoEvent(
  forcedType?: EventType,
  forceRare = false
): PrinterEvent {
  demoCounter += 1;
  const user = DEMO_USERS[Math.floor(Math.random() * DEMO_USERS.length)];
  const types: EventType[] = ['COMMENT', 'COMMENT', 'GIFT', 'FOLLOW', 'LIKE', 'SHARE'];
  const type = forcedType ?? types[Math.floor(Math.random() * types.length)];
  const id = `demo-${Date.now()}-${demoCounter}`;

  const base = {
    id,
    dedupeKey: id,
    type,
    source: 'DEMO' as const,
    timestamp: Date.now(),
    user: {
      userId: `demo-uid-${user.uniqueId}`,
      uniqueId: user.uniqueId,
      nickname: user.nickname,
    },
  };

  if (type === 'COMMENT') {
    return {
      ...base,
      comment: DEMO_COMMENTS[Math.floor(Math.random() * DEMO_COMMENTS.length)],
    };
  }

  if (type === 'GIFT') {
    const isRare = forceRare || Math.random() < 0.22;
    const pool = isRare ? RARE_GIFTS : STANDARD_GIFTS;
    const gift = pool[Math.floor(Math.random() * pool.length)];
    const repeatCount = isRare ? 1 : Math.floor(Math.random() * 5) + 1;
    return {
      ...base,
      gift: {
        giftId: gift.giftId,
        giftName: gift.giftName,
        repeatCount,
        diamondCount: gift.diamondCount,
        totalDiamonds: gift.diamondCount * repeatCount,
        isRare,
      },
    };
  }

  if (type === 'LIKE') {
    const likeCount = Math.floor(Math.random() * 12) + 3;
    return {
      ...base,
      like: {
        likeCount,
        totalLikeCount: likeCount,
      },
    };
  }

  return base;
}
