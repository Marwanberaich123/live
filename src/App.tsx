import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, EyeOff, Printer, Sparkles } from 'lucide-react';
import { ArchiveDrawer } from './components/ArchiveDrawer';
import { ControlDrawer } from './components/ControlDrawer';
import {
  type FloatingHeart,
  FloatingLikesOverlay,
} from './components/FloatingLikesOverlay';
import { printerAudio } from './audio/printerAudio';
import { PrinterScene } from './three/PrinterScene';
import type {
  AppMode,
  ArchiveItem,
  EventType,
  LiveConnectionStatus,
  LiveStats,
  PrinterEvent,
  PrinterSettings,
  ServerWsMessage,
} from './types/events';
import { createDemoEvent } from './utils/demoGenerator';

const SETTINGS_STORAGE_KEY = 'tiktok_3d_printer_settings_v1';
const ARCHIVE_STORAGE_KEY = 'tiktok_3d_printer_archive_v1';

const DEFAULT_SETTINGS: PrinterSettings = {
  mode: 'LIVE',
  username: '',
  printSpeed: 1.2,
  paperSize: 'standard',
  soundProfile: 'thermal',
  soundVolume: 0.65,
  rgbPreset: 'tiktok',
  cameraPreset: 'studio',
  verticalFrame: false,
  enabledEvents: {
    COMMENT: true,
    GIFT: true,
    FOLLOW: true,
    LIKE: false,
    SHARE: true,
  },
};

function loadInitialSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      enabledEvents: {
        ...DEFAULT_SETTINGS.enabledEvents,
        ...(parsed?.enabledEvents || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialArchive(): ArchiveItem[] {
  try {
    const raw = localStorage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
  } catch {
    return [];
  }
}

function summarizeEvent(event: PrinterEvent): string {
  switch (event.type) {
    case 'COMMENT':
      return event.comment || '';
    case 'GIFT':
      return `${event.gift?.giftName || 'Gift'} ×${event.gift?.repeatCount ?? 1} (${event.gift?.totalDiamonds ?? 0} 💎)`;
    case 'FOLLOW':
      return 'متابعة جديدة للحساب';
    case 'SHARE':
      return 'مشاركة البث المباشر';
    case 'LIKE':
      return `أرسل +${event.like?.likeCount ?? 1} إعجاب`;
  }
}

export default function App() {
  // Parse OBS query params once
  const urlParams =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const isUrlObs = urlParams.get('obs') === '1';
  const isTransparentObs = urlParams.get('transparent') === '1';
  const urlModeParam = urlParams.get('mode');
  const urlChannelParam = urlParams.get('channel');

  const [settings, setSettings] = useState<PrinterSettings>(() => {
    const initial = loadInitialSettings();
    if (urlModeParam === 'demo') initial.mode = 'DEMO';
    if (urlModeParam === 'live') initial.mode = 'LIVE';
    if (urlChannelParam) initial.username = urlChannelParam;
    if (isUrlObs) {
      initial.verticalFrame = true;
      initial.cameraPreset = 'vertical';
    }
    return initial;
  });

  const [archive, setArchive] = useState<ArchiveItem[]>(loadInitialArchive);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [manualObsView, setManualObsView] = useState(false);

  const [wsConnected, setWsConnected] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveConnectionStatus>({
    state: 'DISCONNECTED',
    username: '',
    viewerCount: 0,
    totalLikes: 0,
  });

  const [stats, setStats] = useState<LiveStats>({
    comments: 0,
    gifts: 0,
    follows: 0,
    likes: 0,
    shares: 0,
    printedTotal: 0,
  });

  const [hearts, setHearts] = useState<FloatingHeart[]>([]);
  const [queueLength, setQueueLength] = useState(0);
  const [isPrinting, setIsPrinting] = useState(false);
  const [demoAutoRunning, setDemoAutoRunning] = useState(false);
  const [streakBanner, setStreakBanner] = useState<{
    uniqueId: string;
    giftName: string;
    repeatCount: number;
  } | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const printerSceneRef = useRef<PrinterScene | null>(null);
  const printQueueRef = useRef<PrinterEvent[]>([]);
  const isPrintingRef = useRef(false);
  const dedupeKeysRef = useRef<Set<string>>(new Set());
  const dedupeOrderRef = useRef<string[]>([]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const obsCleanMode = isUrlObs || manualObsView;

  // Persist settings & archive in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archive.slice(0, 200)));
    } catch {
      // Ignore quota errors
    }
  }, [archive]);

  const spawnHearts = useCallback((count: number) => {
    const burst = Math.min(8, Math.max(1, Math.ceil(count / 2)));
    const colors = ['#fe2c55', '#25f4ee', '#fb7185', '#f43f5e', '#fbbf24'];
    const created: FloatingHeart[] = Array.from({ length: burst }).map((_, idx) => ({
      id: `heart-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${idx}`,
      xPercent: 10 + Math.random() * 75,
      driftX: (Math.random() - 0.5) * 44,
      rot: (Math.random() - 0.5) * 32,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: 16 + Math.floor(Math.random() * 14),
    }));

    setHearts((prev) => [...prev.slice(-36), ...created]);
    setTimeout(() => {
      const ids = new Set(created.map((h) => h.id));
      setHearts((prev) => prev.filter((h) => !ids.has(h.id)));
    }, 2500);
  }, []);

  const processNextInQueue = useCallback(() => {
    if (isPrintingRef.current) return;
    const next = printQueueRef.current.shift();
    setQueueLength(printQueueRef.current.length);
    if (!next || !printerSceneRef.current) return;

    isPrintingRef.current = true;
    setIsPrinting(true);
    printerSceneRef.current.startPrintJob(next).catch(() => {
      isPrintingRef.current = false;
      setIsPrinting(false);
      processNextInQueue();
    });
  }, []);

  const handleIncomingEvent = useCallback(
    (event: PrinterEvent) => {
      const currentSettings = settingsRef.current;

      // Strict isolation between LIVE and DEMO modes
      if (currentSettings.mode === 'LIVE' && event.source !== 'LIVE') return;
      if (currentSettings.mode === 'DEMO' && event.source !== 'DEMO') return;

      // Client-side deduplication
      if (dedupeKeysRef.current.has(event.dedupeKey)) return;
      dedupeKeysRef.current.add(event.dedupeKey);
      dedupeOrderRef.current.push(event.dedupeKey);
      if (dedupeOrderRef.current.length > 2500) {
        const oldest = dedupeOrderRef.current.shift();
        if (oldest) dedupeKeysRef.current.delete(oldest);
      }

      // Update live counters
      setStats((prev) => ({
        ...prev,
        comments: prev.comments + (event.type === 'COMMENT' ? 1 : 0),
        gifts: prev.gifts + (event.type === 'GIFT' ? event.gift?.repeatCount ?? 1 : 0),
        follows: prev.follows + (event.type === 'FOLLOW' ? 1 : 0),
        likes: prev.likes + (event.type === 'LIKE' ? event.like?.likeCount ?? 1 : 0),
        shares: prev.shares + (event.type === 'SHARE' ? 1 : 0),
      }));

      // Floating hearts & total likes handling
      if (event.type === 'LIKE') {
        const count = event.like?.likeCount ?? 1;
        spawnHearts(count);
        printerAudio.playLikePop(
          currentSettings.soundProfile,
          currentSettings.soundVolume
        );
        if (event.source === 'DEMO') {
          setLiveStatus((prev) => ({
            ...prev,
            totalLikes: prev.totalLikes + count,
          }));
        } else if (event.like?.totalLikeCount) {
          setLiveStatus((prev) => ({
            ...prev,
            totalLikes: Math.max(prev.totalLikes, event.like!.totalLikeCount),
          }));
        }
      }

      // Check print filter
      if (!currentSettings.enabledEvents[event.type]) {
        return;
      }

      // Cap backlog to keep real-time responsiveness
      if (printQueueRef.current.length >= 40) {
        printQueueRef.current.shift();
      }
      printQueueRef.current.push(event);
      setQueueLength(printQueueRef.current.length);
      processNextInQueue();
    },
    [processNextInQueue, spawnHearts]
  );

  // Mount Three.js 3D Printer Scene once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const scene = new PrinterScene({
      container: mount,
      transparentBg: isTransparentObs,
      onJobComplete: (printedEvent) => {
        isPrintingRef.current = false;
        setIsPrinting(false);

        setStats((prev) => ({
          ...prev,
          printedTotal: prev.printedTotal + 1,
        }));

        setArchive((prev) =>
          [
            {
              id: printedEvent.id,
              type: printedEvent.type,
              source: printedEvent.source,
              uniqueId: printedEvent.user.uniqueId,
              nickname: printedEvent.user.nickname,
              avatarUrl: printedEvent.user.avatarUrl,
              summary: summarizeEvent(printedEvent),
              isRare: printedEvent.gift?.isRare,
              timestamp: printedEvent.timestamp,
            },
            ...prev,
          ].slice(0, 200)
        );

        processNextInQueue();
      },
    });

    printerSceneRef.current = scene;
    return () => {
      scene.dispose();
      printerSceneRef.current = null;
    };
  }, [isTransparentObs, processNextInQueue]);

  // Sync printer scene settings
  useEffect(() => {
    printerSceneRef.current?.updateSettings({
      printSpeed: settings.printSpeed,
      paperSize: settings.paperSize,
      rgbPreset: settings.rgbPreset,
      soundProfile: settings.soundProfile,
      soundVolume: settings.soundVolume,
    });
  }, [
    settings.printSpeed,
    settings.paperSize,
    settings.rgbPreset,
    settings.soundProfile,
    settings.soundVolume,
  ]);

  // Sync camera preset
  useEffect(() => {
    printerSceneRef.current?.setCameraPreset(settings.cameraPreset);
  }, [settings.cameraPreset]);

  // WebSocket client with auto-reconnect
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let unmounted = false;

    const connectWs = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        if (!unmounted) setWsConnected(true);
      };

      ws.onmessage = (msgEvent) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(msgEvent.data) as ServerWsMessage;
          if (msg.type === 'STATUS') {
            setLiveStatus(msg.payload);
          } else if (msg.type === 'EVENT') {
            handleIncomingEvent(msg.payload);
          } else if (msg.type === 'STREAK_PREVIEW') {
            setStreakBanner(msg.payload);
            window.setTimeout(() => {
              setStreakBanner((cur) =>
                cur?.uniqueId === msg.payload.uniqueId &&
                cur?.giftName === msg.payload.giftName
                  ? null
                  : cur
              );
            }, 2500);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connectWs, 2500);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connectWs();

    return () => {
      unmounted = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [handleIncomingEvent]);

  // Auto-connect in OBS mode if ?obs=1&mode=live&channel=username
  useEffect(() => {
    if (isUrlObs && urlModeParam === 'live' && urlChannelParam) {
      fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: urlChannelParam }),
      }).catch(() => {});
    }
  }, [isUrlObs, urlModeParam, urlChannelParam]);

  // Demo Auto Stream loop (strictly only in DEMO Mode)
  useEffect(() => {
    if (settings.mode !== 'DEMO' || !demoAutoRunning) return;
    const interval = window.setInterval(() => {
      handleIncomingEvent(createDemoEvent());
    }, 2600);
    return () => clearInterval(interval);
  }, [settings.mode, demoAutoRunning, handleIncomingEvent]);

  // Keyboard shortcut 'H' to toggle control panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setControlsCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const updateSettings = useCallback((patch: Partial<PrinterSettings>) => {
    printerAudio.unlock();
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleConnectLive = useCallback(async (username: string) => {
    printerAudio.unlock();
    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLiveStatus((prev) => ({
          ...(data?.status || prev),
          state: 'ERROR',
          errorMessage: data?.error || 'تعذر الاتصال بالبث المباشر',
        }));
      }
    } catch {
      setLiveStatus((prev) => ({
        ...prev,
        state: 'ERROR',
        errorMessage: 'تعذر الوصول إلى الخادم الخلفي.',
      }));
    }
  }, []);

  const handleDisconnectLive = useCallback(async () => {
    await fetch('/api/disconnect', { method: 'POST' }).catch(() => {});
  }, []);

  const handleSwitchMode = useCallback(
    async (mode: AppMode) => {
      printerAudio.unlock();
      if (mode === settingsRef.current.mode) return;
      printQueueRef.current = [];
      setQueueLength(0);

      if (mode === 'DEMO') {
        await handleDisconnectLive();
      } else {
        setDemoAutoRunning(false);
      }
      updateSettings({ mode });
    },
    [handleDisconnectLive, updateSettings]
  );

  const handleTriggerTestEvent = useCallback(
    (type: EventType, isRare = false) => {
      if (settingsRef.current.mode !== 'DEMO') return;
      printerAudio.unlock();
      handleIncomingEvent(createDemoEvent(type, isRare));
    },
    [handleIncomingEvent]
  );

  return (
    <div
      className={`relative h-screen w-screen overflow-hidden select-none ${
        isTransparentObs ? 'bg-transparent' : 'bg-[#07090e]'
      }`}
    >
      {/* Top Studio Header Bar (hidden in OBS clean view) */}
      {!obsCleanMode && (
        <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-6 border-b border-white/10 bg-[#07090e]/90 px-5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#25f4ee] to-[#fe2c55] text-slate-950">
              <Printer className="h-5 w-5" />
            </div>
            <h1 className="font-display truncate text-base font-bold tracking-wide text-white sm:text-lg">
              TikTok LIVE 3D PRINTER
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-400">
              {settings.mode === 'DEMO'
                ? 'وضع التجربة (Demo Mode)'
                : liveStatus.state === 'CONNECTED'
                ? `بث مباشر: @${liveStatus.username}`
                : 'وضع البث الحقيقي (Live Mode)'}
            </span>

            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#121928] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#25f4ee]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="h-4 w-4 text-[#25f4ee]" />
              <span>الأرشيف</span>
              <span className="font-mono-num text-[#25f4ee]">
                ({archive.length})
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Exit Manual OBS Clean Mode Button */}
      {manualObsView && !isUrlObs && (
        <button
          type="button"
          onClick={() => setManualObsView(false)}
          className="fixed top-4 right-4 z-50 flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#0b101b]/90 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
        >
          <EyeOff className="h-4 w-4 text-[#25f4ee]" />
          <span>الخروج من وضع OBS</span>
        </button>
      )}

      {/* Main 3D Stage (Supports Fullscreen Studio OR 1080x1920 9:16 Vertical Framing) */}
      <main
        className={`relative flex h-full w-full items-center justify-center ${
          !obsCleanMode ? 'pt-14' : ''
        }`}
      >
        <div
          className={
            settings.verticalFrame && !isUrlObs
              ? 'relative aspect-[9/16] h-[min(86vh,900px)] max-w-full overflow-hidden rounded-3xl border-2 border-[#25f4ee]/40 shadow-2xl'
              : 'relative h-full w-full'
          }
        >
          {/* Dedicated Three.js Canvas Mount */}
          <div ref={canvasMountRef} className="h-full w-full" />

          {/* Floating Hearts & Likes Counter Overlay */}
          <FloatingLikesOverlay
            hearts={hearts}
            totalLikes={
              settings.mode === 'LIVE'
                ? Math.max(liveStatus.totalLikes, stats.likes)
                : stats.likes
            }
          />

          {/* Live Gift Streak Banner */}
          {streakBanner && (
            <div className="pointer-events-none absolute top-4 right-4 z-20 flex items-center gap-2 rounded-xl border border-amber-400/50 bg-[#0b101b]/95 px-3.5 py-2 shadow-xl">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span className="text-xs font-bold text-white">
                @{streakBanner.uniqueId} يرسل {streakBanner.giftName}
              </span>
              <span className="font-mono-num text-sm font-extrabold text-amber-400">
                ×{streakBanner.repeatCount}
              </span>
            </div>
          )}

          {/* Vertical 1080x1920 Frame Label */}
          {settings.verticalFrame && !obsCleanMode && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg bg-[#0b101b]/90 px-3 py-1 font-mono-num text-[11px] text-slate-300 border border-white/10">
              1080×1920 Vertical Broadcast Frame (9:16)
            </div>
          )}
        </div>
      </main>

      {/* Collapsible Bottom Control Dock (hidden in OBS clean view) */}
      {!obsCleanMode && (
        <ControlDrawer
          collapsed={controlsCollapsed}
          onToggleCollapse={() => setControlsCollapsed((p) => !p)}
          settings={settings}
          onUpdateSettings={updateSettings}
          onSwitchMode={handleSwitchMode}
          liveStatus={liveStatus}
          wsConnected={wsConnected}
          onConnectLive={handleConnectLive}
          onDisconnectLive={handleDisconnectLive}
          stats={stats}
          queueLength={queueLength}
          isPrinting={isPrinting}
          demoAutoRunning={demoAutoRunning}
          onToggleDemoAuto={() => setDemoAutoRunning((p) => !p)}
          onTriggerTestEvent={handleTriggerTestEvent}
          onEnterObsMode={() => setManualObsView(true)}
        />
      )}

      {/* Printed Users Archive Drawer */}
      <ArchiveDrawer
        open={archiveOpen}
        items={archive}
        onClose={() => setArchiveOpen(false)}
        onClear={() => setArchive([])}
      />
    </div>
  );
}
