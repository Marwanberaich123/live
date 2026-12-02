import { useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Gift,
  Heart,
  MessageSquare,
  Monitor,
  Play,
  Plug,
  PlugZap,
  Share2,
  Sliders,
  Sparkles,
  Square,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AppMode,
  CameraPreset,
  EventType,
  LiveConnectionStatus,
  LiveStats,
  PaperSize,
  PrinterSettings,
  RgbPreset,
  SoundProfile,
} from '../types/events';

interface ControlDrawerProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  settings: PrinterSettings;
  onUpdateSettings: (patch: Partial<PrinterSettings>) => void;
  onSwitchMode: (mode: AppMode) => void;
  liveStatus: LiveConnectionStatus;
  wsConnected: boolean;
  onConnectLive: (username: string) => Promise<void>;
  onDisconnectLive: () => Promise<void>;
  stats: LiveStats;
  queueLength: number;
  isPrinting: boolean;
  demoAutoRunning: boolean;
  onToggleDemoAuto: () => void;
  onTriggerTestEvent: (type: EventType, isRare?: boolean) => void;
  onEnterObsMode: () => void;
}

type DockTab = 'connection' | 'printer' | 'demo_obs';

const EVENT_LABELS: { key: EventType; label: string }[] = [
  { key: 'COMMENT', label: 'التعليقات (COMMENT)' },
  { key: 'GIFT', label: 'الهدايا (GIFT)' },
  { key: 'FOLLOW', label: 'المتابعات (FOLLOW)' },
  { key: 'SHARE', label: 'المشاركات (SHARE)' },
  { key: 'LIKE', label: 'الإعجابات (LIKE)' },
];

export function ControlDrawer({
  collapsed,
  onToggleCollapse,
  settings,
  onUpdateSettings,
  onSwitchMode,
  liveStatus,
  wsConnected,
  onConnectLive,
  onDisconnectLive,
  stats,
  queueLength,
  isPrinting,
  demoAutoRunning,
  onToggleDemoAuto,
  onTriggerTestEvent,
  onEnterObsMode,
}: ControlDrawerProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('connection');
  const [copiedObs, setCopiedObs] = useState(false);

  const isLiveMode = settings.mode === 'LIVE';
  const isConnecting = liveStatus.state === 'CONNECTING';
  const isConnected = liveStatus.state === 'CONNECTED';

  const obsUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?obs=1&transparent=1&mode=${
          isLiveMode ? 'live' : 'demo'
        }${
          isLiveMode && settings.username.trim()
            ? `&channel=${encodeURIComponent(settings.username.trim().replace(/^@+/, ''))}`
            : ''
        }`
      : '';

  const handleCopyObs = () => {
    if (!obsUrl) return;
    navigator.clipboard?.writeText(obsUrl).then(() => {
      setCopiedObs(true);
      setTimeout(() => setCopiedObs(false), 2000);
    });
  };

  const toggleEventFilter = (key: EventType) => {
    onUpdateSettings({
      enabledEvents: {
        ...settings.enabledEvents,
        [key]: !settings.enabledEvents[key],
      },
    });
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center px-3">
      {/* Collapse / Expand Handle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto mb-2 flex items-center gap-2 rounded-t-xl rounded-b-lg border border-white/15 bg-[#0b101b]/95 px-4 py-1.5 text-xs font-semibold text-slate-200 shadow-lg hover:border-[#25f4ee]/60 hover:text-white transition-colors cursor-pointer"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-4 w-4 text-[#25f4ee]" />
            <span>إظهار لوحة التحكم (H)</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-4 w-4 text-[#25f4ee]" />
            <span>إخفاء لوحة التحكم (H)</span>
          </>
        )}
      </button>

      {/* Main Unified Bottom Control Dock */}
      {!collapsed && (
        <div className="pointer-events-auto w-full max-w-[960px] rounded-2xl border border-white/12 bg-[#0b101b]/95 p-4 shadow-2xl">
          {/* Top Row: Mode Switcher + Tabs + Compact Live Metrics */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            {/* Strict Live vs Demo Mode Switch */}
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#121928] p-1">
              <button
                type="button"
                onClick={() => onSwitchMode('LIVE')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isLiveMode
                    ? 'bg-[#fe2c55] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                LIVE Mode
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('DEMO')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !isLiveMode
                    ? 'bg-[#25f4ee] text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                DEMO Mode
              </button>
            </div>

            {/* Dock Section Tabs */}
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#121928] p-1">
              <button
                type="button"
                onClick={() => setActiveTab('connection')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'connection'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Plug className="h-3.5 w-3.5" />
                <span>البث والأحداث</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('printer')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'printer'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                <span>الطابعة والصوت</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('demo_obs')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'demo_obs'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                <span>Demo و OBS</span>
              </button>
            </div>

            {/* Live Counters Strip */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span>
                تعليقات:{' '}
                <strong className="font-mono-num text-[#25f4ee]">
                  {stats.comments}
                </strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                هدايا:{' '}
                <strong className="font-mono-num text-[#fe2c55]">
                  {stats.gifts}
                </strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                متابعون:{' '}
                <strong className="font-mono-num text-emerald-400">
                  {stats.follows}
                </strong>
              </span>
              <span className="text-slate-600">·</span>
              <span>
                الطابور:{' '}
                <strong className="font-mono-num text-amber-400">
                  {queueLength + (isPrinting ? 1 : 0)}
                </strong>
              </span>
            </div>
          </div>

          {/* Tab 1: Connection & Event Filters */}
          {activeTab === 'connection' && (
            <div className="mt-3.5 space-y-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <input
                    type="text"
                    dir="ltr"
                    value={settings.username}
                    onChange={(e) =>
                      onUpdateSettings({ username: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        isLiveMode &&
                        !isConnecting &&
                        !isConnected &&
                        settings.username.trim()
                      ) {
                        onConnectLive(settings.username);
                      }
                    }}
                    disabled={!isLiveMode || isConnecting || isConnected}
                    placeholder="@username (اسم حساب TikTok LIVE)"
                    className="w-full rounded-xl border border-white/15 bg-[#121928] px-4 py-2.5 text-sm font-mono-num text-white placeholder-slate-500 focus:border-[#25f4ee] focus:outline-none disabled:opacity-50"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={
                      !isLiveMode ||
                      isConnecting ||
                      isConnected ||
                      !settings.username.trim()
                    }
                    onClick={() => onConnectLive(settings.username)}
                    className="flex items-center gap-2 rounded-xl bg-[#fe2c55] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#e11d48] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <PlugZap className="h-4 w-4" />
                    <span>{isConnecting ? 'جاري الاتصال...' : 'Connect LIVE'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isLiveMode || (!isConnected && !isConnecting)}
                    onClick={onDisconnectLive}
                    className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>

              {/* Real Connection Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#121928] px-3.5 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-400">حالة الاتصال:</span>
                  {!isLiveMode ? (
                    <span className="font-bold text-[#25f4ee]">
                      وضع Demo نشط (اتصال محلي تجريبي منفصل عن البث الحقيقي)
                    </span>
                  ) : liveStatus.state === 'CONNECTED' ? (
                    <span className="font-bold text-emerald-400">
                      متصل فعلياً ببث @{liveStatus.username} · الغرفة {liveStatus.roomId || '—'} · المشاهدون: {liveStatus.viewerCount.toLocaleString()}
                    </span>
                  ) : liveStatus.state === 'CONNECTING' ? (
                    <span className="font-bold text-amber-300">
                      جاري الاتصال بغرفة @{liveStatus.username}...
                    </span>
                  ) : liveStatus.state === 'ERROR' ? (
                    <span className="font-bold text-rose-400">
                      خطأ اتصال: {liveStatus.errorMessage}
                    </span>
                  ) : (
                    <span className="text-slate-300">
                      غير متصل {liveStatus.errorMessage ? `(${liveStatus.errorMessage})` : ''}
                    </span>
                  )}
                </div>

                <span className="font-mono-num text-[11px] text-slate-400">
                  WebSocket: {wsConnected ? 'متصل' : 'منقطع'}
                </span>
              </div>

              {/* Event Filter Checkboxes */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-400 ml-1">
                  الأحداث المسموح بطباعتها:
                </span>
                {EVENT_LABELS.map(({ key, label }) => {
                  const active = settings.enabledEvents[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleEventFilter(key)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-[#25f4ee]/60 bg-[#25f4ee]/15 text-[#25f4ee]'
                          : 'border-white/10 bg-[#121928] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Check
                        className={`h-3.5 w-3.5 ${
                          active ? 'opacity-100' : 'opacity-25'
                        }`}
                      />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tab 2: Printer Speed, Paper Size, RGB, Sound, Camera */}
          {activeTab === 'printer' && (
            <div className="mt-3.5 grid grid-cols-1 gap-4 md:grid-cols-3">
              {/* Speed & Paper Size */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#121928] p-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-300">سرعة الطباعة</span>
                    <span className="font-mono-num font-bold text-[#25f4ee]">
                      {settings.printSpeed.toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="3"
                    step="0.1"
                    value={settings.printSpeed}
                    onChange={(e) =>
                      onUpdateSettings({ printSpeed: Number(e.target.value) })
                    }
                    className="w-full accent-[#25f4ee] cursor-pointer"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-300">
                    حجم الورقة
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['compact', 'صغير'],
                        ['standard', 'متوسط'],
                        ['large', 'كبير'],
                      ] as [PaperSize, string][]
                    ).map(([size, label]) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => onUpdateSettings({ paperSize: size })}
                        className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          settings.paperSize === size
                            ? 'bg-[#25f4ee] text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sound Profile & Volume */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#121928] p-3">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-300">
                    المؤثرات الصوتية
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['thermal', 'حرارية (Thermal)'],
                        ['dotmatrix', 'نقطية (Matrix)'],
                        ['futuristic', 'مستقبلية (Laser)'],
                        ['silent', 'صامت'],
                      ] as [SoundProfile, string][]
                    ).map(([prof, label]) => (
                      <button
                        key={prof}
                        type="button"
                        onClick={() => onUpdateSettings({ soundProfile: prof })}
                        className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          settings.soundProfile === prof
                            ? 'bg-[#fe2c55] text-white'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                      {settings.soundVolume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-[#25f4ee]" />
                      )}
                      مستوى الصوت
                    </span>
                    <span className="font-mono-num text-slate-300">
                      {Math.round(settings.soundVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.soundVolume}
                    onChange={(e) =>
                      onUpdateSettings({ soundVolume: Number(e.target.value) })
                    }
                    className="w-full accent-[#fe2c55] cursor-pointer"
                  />
                </div>
              </div>

              {/* RGB & Camera Presets */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#121928] p-3">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-300">
                    إضاءة RGB والنيون
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['tiktok', 'TikTok'],
                        ['cyber', 'سايبر'],
                        ['gold', 'ذهبي'],
                        ['emerald', 'زمردي'],
                        ['rainbow', 'قوس قزح'],
                      ] as [RgbPreset, string][]
                    ).map(([rgb, label]) => (
                      <button
                        key={rgb}
                        type="button"
                        onClick={() => onUpdateSettings({ rgbPreset: rgb })}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          settings.rgbPreset === rgb
                            ? 'bg-white text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                    <Camera className="h-3.5 w-3.5 text-[#25f4ee]" />
                    زاوية الكاميرا
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['studio', 'استوديو 3/4'],
                        ['vertical', 'عمودي 9:16'],
                        ['macro', 'رأس الطباعة'],
                      ] as [CameraPreset, string][]
                    ).map(([cam, label]) => (
                      <button
                        key={cam}
                        type="button"
                        onClick={() => onUpdateSettings({ cameraPreset: cam })}
                        className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          settings.cameraPreset === cam
                            ? 'bg-[#25f4ee] text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: Demo Testing & OBS 1080x1920 Controls */}
          {activeTab === 'demo_obs' && (
            <div className="mt-3.5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Demo Test Buttons */}
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#121928] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    اختبار الأحداث والتشغيل التجريبي
                  </span>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={onToggleDemoAuto}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                      demoAutoRunning
                        ? 'bg-rose-500 text-white'
                        : 'bg-[#25f4ee] text-slate-950'
                    }`}
                  >
                    {demoAutoRunning ? (
                      <>
                        <Square className="h-3.5 w-3.5" />
                        <span>إيقاف Demo التلقائي</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>تشغيل Demo تلقائي</span>
                      </>
                    )}
                  </button>
                </div>

                {isLiveMode && (
                  <p className="text-[11px] text-amber-300">
                    تم تعطيل أحداث الاختبار في وضع LIVE لمنع اختلاط الأحداث الوهمية بالبث الحقيقي. بدّل إلى DEMO Mode للاختبار.
                  </p>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('COMMENT')}
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#25f4ee]" />
                    <span>تعليق</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('GIFT', false)}
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Gift className="h-3.5 w-3.5 text-[#fe2c55]" />
                    <span>هدية</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('GIFT', true)}
                    className="flex items-center justify-center gap-1 rounded-lg bg-amber-500/20 border border-amber-500/40 px-2 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/30 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>هدية نادرة</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('FOLLOW')}
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-emerald-400" />
                    <span>متابعة</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('LIKE')}
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Heart className="h-3.5 w-3.5 text-rose-400" />
                    <span>إعجاب</span>
                  </button>
                  <button
                    type="button"
                    disabled={isLiveMode}
                    onClick={() => onTriggerTestEvent('SHARE')}
                    className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Share2 className="h-3.5 w-3.5 text-blue-400" />
                    <span>مشاركة</span>
                  </button>
                </div>
              </div>

              {/* OBS Browser Source & 1080x1920 Vertical Framing */}
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#121928] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    إعداد البث العمودي 1080×1920 و OBS
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          verticalFrame: !settings.verticalFrame,
                          cameraPreset: !settings.verticalFrame ? 'vertical' : 'studio',
                        })
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        settings.verticalFrame
                          ? 'bg-[#25f4ee] text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {settings.verticalFrame ? 'إطار 9:16 مفعل' : 'معاينة 9:16'}
                    </button>

                    <button
                      type="button"
                      onClick={onEnterObsMode}
                      className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      عرض OBS النظيف
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-400">
                  استخدم هذا الرابط كـ Browser Source داخل OBS Studio بأبعاد 1080×1920 مع خلفية شفافة:
                </p>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={obsUrl}
                    className="flex-1 truncate rounded-lg border border-white/10 bg-[#07090e] px-2.5 py-1.5 font-mono-num text-[11px] text-slate-300"
                  />
                  <button
                    type="button"
                    onClick={handleCopyObs}
                    className="flex items-center gap-1 rounded-lg bg-[#25f4ee] px-3 py-1.5 text-xs font-bold text-slate-950 hover:opacity-90 shrink-0 cursor-pointer"
                  >
                    {copiedObs ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ الرابط</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
