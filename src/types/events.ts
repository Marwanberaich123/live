export type EventType = 'COMMENT' | 'GIFT' | 'FOLLOW' | 'LIKE' | 'SHARE';

export type AppMode = 'LIVE' | 'DEMO';

export type ConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'ERROR';

export type SoundProfile = 'thermal' | 'dotmatrix' | 'futuristic' | 'silent';

export type PaperSize = 'compact' | 'standard' | 'large';

export type RgbPreset = 'tiktok' | 'cyber' | 'gold' | 'emerald' | 'rainbow';

export type CameraPreset = 'studio' | 'vertical' | 'macro';

export interface PrinterEvent {
  id: string;
  dedupeKey: string;
  type: EventType;
  source: AppMode;
  timestamp: number;
  user: {
    userId: string;
    uniqueId: string;
    nickname: string;
    avatarUrl?: string;
  };
  comment?: string;
  gift?: {
    giftId: number;
    giftName: string;
    repeatCount: number;
    diamondCount: number;
    totalDiamonds: number;
    isRare: boolean;
    giftImageUrl?: string;
  };
  like?: {
    likeCount: number;
    totalLikeCount: number;
  };
}

export interface LiveConnectionStatus {
  state: ConnectionState;
  username: string;
  roomId?: string;
  viewerCount: number;
  totalLikes: number;
  errorMessage?: string;
  connectedAt?: number;
}

export interface LiveStats {
  comments: number;
  gifts: number;
  follows: number;
  likes: number;
  shares: number;
  printedTotal: number;
}

export interface EventFilterConfig {
  COMMENT: boolean;
  GIFT: boolean;
  FOLLOW: boolean;
  LIKE: boolean;
  SHARE: boolean;
}

export interface PrinterSettings {
  mode: AppMode;
  username: string;
  printSpeed: number; // 0.5 to 3.0
  paperSize: PaperSize;
  soundProfile: SoundProfile;
  soundVolume: number; // 0 to 1
  rgbPreset: RgbPreset;
  cameraPreset: CameraPreset;
  verticalFrame: boolean; // 1080x1920 preview framing
  enabledEvents: EventFilterConfig;
}

export interface ArchiveItem {
  id: string;
  type: EventType;
  source: AppMode;
  uniqueId: string;
  nickname: string;
  avatarUrl?: string;
  summary: string;
  isRare?: boolean;
  timestamp: number;
}

export type ServerWsMessage =
  | { type: 'STATUS'; payload: LiveConnectionStatus }
  | { type: 'EVENT'; payload: PrinterEvent }
  | { type: 'STREAK_PREVIEW'; payload: { uniqueId: string; giftName: string; repeatCount: number; giftId: number } };
