import {
  ControlEvent,
  TikTokLiveConnection,
  WebcastEvent,
} from 'tiktok-live-connector';
import type {
  LiveConnectionStatus,
  PrinterEvent,
  ServerWsMessage,
} from '../src/types/events.js';

interface PendingStreak {
  timer: NodeJS.Timeout;
  event: PrinterEvent;
}

const MAX_DEDUPE_IDS = 3000;
const STREAK_FALLBACK_MS = 3200;

export function normalizeTikTokUsername(raw: string): string {
  let clean = raw.trim();
  const urlMatch = clean.match(/tiktok\.com\/@([a-zA-Z0-9._]+)/i);
  if (urlMatch?.[1]) {
    clean = urlMatch[1];
  }
  clean = clean.replace(/^@+/, '').trim();
  if (!/^[a-zA-Z0-9._]{2,32}$/.test(clean)) {
    throw new Error(
      'اسم المستخدم غير صالح. أدخل اسم حساب TikTok مثل @username (حروف إنجليزية وأرقام ونقاط فقط).'
    );
  }
  return clean;
}

function extractAvatarUrl(user: any): string | undefined {
  const candidates = [
    user?.profilePicture?.urls?.[0],
    user?.profilePicture?.url?.[0],
    user?.avatarThumb?.urlList?.[0],
  ];
  const found = candidates.find(
    (u) => typeof u === 'string' && u.startsWith('https://')
  );
  return found;
}

function formatErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : 'تعذر الاتصال ببث TikTok LIVE';

  const lower = raw.toLowerCase();
  if (lower.includes('offline') || lower.includes('userofflineerror') || lower.includes('not live')) {
    return 'الحساب غير متصل بالبث المباشر حالياً (User is offline).';
  }
  if (lower.includes('ratelimit') || lower.includes('429') || lower.includes('too many')) {
    return 'تم تجاوز حد الطلبات المؤقت من خادم التوقيع. انتظر دقيقة وحاول مجدداً.';
  }
  if (lower.includes('sign') && lower.includes('api')) {
    return `تعذر الحصول على توقيع الاتصال من خادم البث (${raw}).`;
  }
  if (lower.includes('invaliduniqueid') || lower.includes('not found')) {
    return 'تعذر العثور على هذا الحساب على TikTok.';
  }
  return raw;
}

export class TikTokLiveManager {
  private connection: TikTokLiveConnection | null = null;
  private broadcast: (msg: ServerWsMessage) => void;
  private dedupeKeys = new Set<string>();
  private dedupeOrder: string[] = [];
  private pendingStreaks = new Map<string, PendingStreak>();
  private status: LiveConnectionStatus = {
    state: 'DISCONNECTED',
    username: '',
    viewerCount: 0,
    totalLikes: 0,
  };
  private activeSessionToken = 0;

  constructor(broadcast: (msg: ServerWsMessage) => void) {
    this.broadcast = broadcast;
  }

  public getStatus(): LiveConnectionStatus {
    return { ...this.status };
  }

  private setStatus(partial: Partial<LiveConnectionStatus>): void {
    this.status = {
      ...this.status,
      ...partial,
    };
    this.broadcast({ type: 'STATUS', payload: this.getStatus() });
  }

  private markSeen(key: string): boolean {
    if (this.dedupeKeys.has(key)) return false;
    this.dedupeKeys.add(key);
    this.dedupeOrder.push(key);
    if (this.dedupeOrder.length > MAX_DEDUPE_IDS) {
      const oldest = this.dedupeOrder.shift();
      if (oldest) this.dedupeKeys.delete(oldest);
    }
    return true;
  }

  private emitPrinterEvent(event: PrinterEvent): void {
    if (!this.markSeen(event.dedupeKey)) {
      return;
    }
    this.broadcast({ type: 'EVENT', payload: event });
  }

  private clearPendingStreaks(flushAll = false): void {
    for (const [key, entry] of this.pendingStreaks.entries()) {
      clearTimeout(entry.timer);
      if (flushAll) {
        this.emitPrinterEvent(entry.event);
      }
      this.pendingStreaks.delete(key);
    }
  }

  public async disconnect(): Promise<LiveConnectionStatus> {
    this.activeSessionToken += 1;
    this.clearPendingStreaks(false);
    const conn = this.connection;
    this.connection = null;

    if (conn) {
      try {
        await conn.disconnect();
      } catch {
        // Ignore teardown errors
      }
    }

    this.setStatus({
      state: 'DISCONNECTED',
      roomId: undefined,
      viewerCount: 0,
      errorMessage: undefined,
      connectedAt: undefined,
    });
    return this.getStatus();
  }

  public async connect(rawUsername: string): Promise<LiveConnectionStatus> {
    const username = normalizeTikTokUsername(rawUsername);

    await this.disconnect();
    const sessionToken = ++this.activeSessionToken;

    this.setStatus({
      state: 'CONNECTING',
      username,
      roomId: undefined,
      viewerCount: 0,
      totalLikes: 0,
      errorMessage: undefined,
      connectedAt: undefined,
    });

    const conn = new TikTokLiveConnection(username, {
      processInitialData: false,
      fetchRoomInfoOnConnect: true,
      enableExtendedGiftInfo: true,
    });

    this.connection = conn;
    this.attachListeners(conn, sessionToken, username);

    try {
      const state = await conn.connect();
      if (sessionToken !== this.activeSessionToken) {
        await conn.disconnect().catch(() => {});
        return this.getStatus();
      }

      const viewerCount =
        Number((state.roomInfo as any)?.user_count ?? (state.roomInfo as any)?.data?.user_count ?? 0) || 0;

      this.setStatus({
        state: 'CONNECTED',
        username,
        roomId: state.roomId || undefined,
        viewerCount,
        errorMessage: undefined,
        connectedAt: Date.now(),
      });
      return this.getStatus();
    } catch (err) {
      if (sessionToken !== this.activeSessionToken) {
        return this.getStatus();
      }
      this.connection = null;
      const errorMessage = formatErrorMessage(err);
      this.setStatus({
        state: 'ERROR',
        username,
        roomId: undefined,
        viewerCount: 0,
        errorMessage,
        connectedAt: undefined,
      });
      throw new Error(errorMessage);
    }
  }

  private attachListeners(
    conn: TikTokLiveConnection,
    sessionToken: number,
    username: string
  ): void {
    const isCurrent = () => sessionToken === this.activeSessionToken;

    conn.on(ControlEvent.DISCONNECTED, ({ reason }) => {
      if (!isCurrent()) return;
      this.clearPendingStreaks(true);
      this.connection = null;
      this.setStatus({
        state: 'DISCONNECTED',
        roomId: undefined,
        viewerCount: 0,
        errorMessage: reason ? `تم قطع الاتصال: ${reason}` : undefined,
      });
    });

    conn.on(ControlEvent.ERROR, ({ info, exception }) => {
      if (!isCurrent()) return;
      const msg = formatErrorMessage(exception || info);
      if (this.status.state !== 'CONNECTED') {
        this.setStatus({
          state: 'ERROR',
          errorMessage: msg,
        });
      }
    });

    conn.on(WebcastEvent.STREAM_END, () => {
      if (!isCurrent()) return;
      this.clearPendingStreaks(true);
      this.connection = null;
      this.setStatus({
        state: 'DISCONNECTED',
        roomId: undefined,
        viewerCount: 0,
        errorMessage: `انتهى البث المباشر للحساب @${username}.`,
      });
    });

    conn.on(WebcastEvent.ROOM_USER, (data: any) => {
      if (!isCurrent()) return;
      const viewerCount = Number(data?.viewerCount ?? 0);
      if (!Number.isNaN(viewerCount)) {
        this.setStatus({ viewerCount });
      }
    });

    conn.on(WebcastEvent.CHAT, (data: any) => {
      if (!isCurrent()) return;
      const uniqueId = data?.user?.uniqueId || 'viewer';
      const nickname = data?.user?.nickname || uniqueId;
      const userId = String(data?.user?.userId || uniqueId);
      const comment = String(data?.comment || '').trim();
      if (!comment) return;

      const msgId = data?.common?.msgId || data?.event?.msgId || `${userId}:${Date.now()}:${comment}`;
      const dedupeKey = `COMMENT:${msgId}`;

      this.emitPrinterEvent({
        id: dedupeKey,
        dedupeKey,
        type: 'COMMENT',
        source: 'LIVE',
        timestamp: Date.now(),
        user: {
          userId,
          uniqueId,
          nickname,
          avatarUrl: extractAvatarUrl(data?.user),
        },
        comment,
      });
    });

    conn.on(WebcastEvent.GIFT, (data: any) => {
      if (!isCurrent()) return;
      const uniqueId = data?.user?.uniqueId || 'gifter';
      const nickname = data?.user?.nickname || uniqueId;
      const userId = String(data?.user?.userId || uniqueId);
      const giftId = Number(data?.giftId ?? data?.giftDetails?.giftId ?? 0);
      const repeatCount = Math.max(1, Number(data?.repeatCount ?? 1));
      const giftType = Number(data?.giftDetails?.giftType ?? data?.extendedGiftInfo?.type ?? 0);
      const repeatEnd = Boolean(data?.repeatEnd);
      const diamondCount = Number(
        data?.giftDetails?.diamondCount ?? data?.extendedGiftInfo?.diamond_count ?? 1
      );
      const giftName =
        data?.giftDetails?.giftName ||
        data?.extendedGiftInfo?.name ||
        `Gift #${giftId}`;
      const giftImageUrl =
        data?.giftDetails?.giftImage?.url?.[0] ||
        data?.extendedGiftInfo?.image?.url_list?.[0];

      const groupId = String(data?.groupId || '');
      const msgId = String(data?.event?.msgId || data?.common?.msgId || '');
      const streakKey = `${userId}:${giftId}:${groupId || 'nogroup'}`;
      const totalDiamonds = diamondCount * repeatCount;
      const isRare = diamondCount >= 100 || totalDiamonds >= 200;

      const event: PrinterEvent = {
        id: `GIFT:${streakKey}:${msgId || Date.now()}`,
        dedupeKey: groupId
          ? `GIFT:${userId}:${giftId}:${groupId}`
          : `GIFT:${msgId || `${userId}:${giftId}:${repeatCount}:${Math.floor(Date.now() / 1500)}`}`,
        type: 'GIFT',
        source: 'LIVE',
        timestamp: Date.now(),
        user: {
          userId,
          uniqueId,
          nickname,
          avatarUrl: extractAvatarUrl(data?.user),
        },
        gift: {
          giftId,
          giftName,
          repeatCount,
          diamondCount,
          totalDiamonds,
          isRare,
          giftImageUrl,
        },
      };

      const isStreakInProgress = giftType === 1 && !repeatEnd;
      if (isStreakInProgress) {
        const existing = this.pendingStreaks.get(streakKey);
        if (existing) clearTimeout(existing.timer);

        this.broadcast({
          type: 'STREAK_PREVIEW',
          payload: { uniqueId, giftName, repeatCount, giftId },
        });

        const timer = setTimeout(() => {
          const latest = this.pendingStreaks.get(streakKey);
          if (latest) {
            this.pendingStreaks.delete(streakKey);
            this.emitPrinterEvent(latest.event);
          }
        }, STREAK_FALLBACK_MS);

        this.pendingStreaks.set(streakKey, { timer, event });
      } else {
        const existing = this.pendingStreaks.get(streakKey);
        if (existing) {
          clearTimeout(existing.timer);
          this.pendingStreaks.delete(streakKey);
        }
        this.emitPrinterEvent(event);
      }
    });

    conn.on(WebcastEvent.FOLLOW, (data: any) => {
      if (!isCurrent()) return;
      const uniqueId = data?.user?.uniqueId || 'follower';
      const nickname = data?.user?.nickname || uniqueId;
      const userId = String(data?.user?.userId || uniqueId);
      const dedupeKey = `FOLLOW:${userId}`;

      this.emitPrinterEvent({
        id: `${dedupeKey}:${Date.now()}`,
        dedupeKey,
        type: 'FOLLOW',
        source: 'LIVE',
        timestamp: Date.now(),
        user: {
          userId,
          uniqueId,
          nickname,
          avatarUrl: extractAvatarUrl(data?.user),
        },
      });
    });

    conn.on(WebcastEvent.SHARE, (data: any) => {
      if (!isCurrent()) return;
      const uniqueId = data?.user?.uniqueId || 'sharer';
      const nickname = data?.user?.nickname || uniqueId;
      const userId = String(data?.user?.userId || uniqueId);
      const msgId = data?.event?.msgId || data?.common?.msgId || `${userId}:${Math.floor(Date.now() / 5000)}`;
      const dedupeKey = `SHARE:${msgId}`;

      this.emitPrinterEvent({
        id: dedupeKey,
        dedupeKey,
        type: 'SHARE',
        source: 'LIVE',
        timestamp: Date.now(),
        user: {
          userId,
          uniqueId,
          nickname,
          avatarUrl: extractAvatarUrl(data?.user),
        },
      });
    });

    conn.on(WebcastEvent.LIKE, (data: any) => {
      if (!isCurrent()) return;
      const uniqueId = data?.user?.uniqueId || 'liker';
      const nickname = data?.user?.nickname || uniqueId;
      const userId = String(data?.user?.userId || uniqueId);
      const likeCount = Math.max(1, Number(data?.likeCount ?? 1));
      const totalLikeCount = Number(data?.totalLikeCount ?? 0);

      if (totalLikeCount > this.status.totalLikes) {
        this.status.totalLikes = totalLikeCount;
      } else {
        this.status.totalLikes += likeCount;
      }

      const msgId = data?.event?.msgId || data?.common?.msgId || `${userId}:${Date.now()}:${likeCount}`;
      const dedupeKey = `LIKE:${msgId}`;

      this.emitPrinterEvent({
        id: dedupeKey,
        dedupeKey,
        type: 'LIKE',
        source: 'LIVE',
        timestamp: Date.now(),
        user: {
          userId,
          uniqueId,
          nickname,
          avatarUrl: extractAvatarUrl(data?.user),
        },
        like: {
          likeCount,
          totalLikeCount: this.status.totalLikes,
        },
      });
    });
  }
}
