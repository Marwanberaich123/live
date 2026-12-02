import { useMemo, useState } from 'react';
import { Archive, Search, Trash2, X } from 'lucide-react';
import type { ArchiveItem, EventType } from '../types/events';

interface ArchiveDrawerProps {
  open: boolean;
  items: ArchiveItem[];
  onClose: () => void;
  onClear: () => void;
}

const TYPE_LABELS: Record<EventType, { ar: string; color: string }> = {
  COMMENT: { ar: 'تعليق', color: 'text-[#25f4ee]' },
  GIFT: { ar: 'هدية', color: 'text-[#fe2c55]' },
  FOLLOW: { ar: 'متابعة', color: 'text-emerald-400' },
  SHARE: { ar: 'مشاركة', color: 'text-blue-400' },
  LIKE: { ar: 'إعجاب', color: 'text-rose-400' },
};

function AvatarThumb({
  url,
  name,
}: {
  url?: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  const proxied =
    url && url.startsWith('https://')
      ? `/api/avatar-proxy?url=${encodeURIComponent(url)}`
      : url;

  if (!proxied || failed) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-slate-200 border border-white/10">
        {name.trim().charAt(0).toUpperCase() || 'T'}
      </div>
    );
  }

  return (
    <img
      src={proxied}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-full object-cover border border-white/15 bg-slate-800"
    />
  );
}

export function ArchiveDrawer({
  open,
  items,
  onClose,
  onClear,
}: ArchiveDrawerProps) {
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | EventType>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filterType !== 'ALL' && item.type !== filterType) return false;
      if (!q) return true;
      return (
        item.uniqueId.toLowerCase().includes(q) ||
        item.nickname.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q)
      );
    });
  }, [items, query, filterType]);

  if (!open) return null;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-full max-w-md flex-col border-r border-white/10 bg-[#0b101b] shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Archive className="h-5 w-5 text-[#25f4ee]" />
          <h2 className="text-base font-bold text-white">
            أرشيف المطبوعات
          </h2>
          <span className="font-mono-num text-xs text-slate-400">
            ({items.length})
          </span>
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>مسح</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الأرشيف"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="space-y-3 border-b border-white/10 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم المستخدم أو النص..."
            className="w-full rounded-lg border border-white/10 bg-[#121928] py-2 pr-9 pl-3 text-sm text-white placeholder-slate-500 focus:border-[#25f4ee] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'COMMENT', 'GIFT', 'FOLLOW', 'SHARE', 'LIKE'] as const).map(
            (t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterType === t
                    ? 'bg-[#25f4ee] text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {t === 'ALL' ? 'الكل' : TYPE_LABELS[t].ar}
              </button>
            )
          )}
        </div>
      </div>

      <div className="custom-scroll flex-1 overflow-y-auto divide-y divide-white/5 px-4">
        {filtered.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center text-center text-sm text-slate-500">
            <p>لا توجد بطاقات مطبوعة مطابقة حالياً</p>
          </div>
        ) : (
          filtered.map((item) => {
            const meta = TYPE_LABELS[item.type];
            return (
              <div key={item.id} className="flex items-start gap-3 py-3.5">
                <AvatarThumb url={item.avatarUrl} name={item.nickname} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-white">
                      {item.nickname}
                    </span>
                    <span className="font-mono-num shrink-0 text-[11px] text-slate-500">
                      {new Date(item.timestamp).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono-num truncate">@{item.uniqueId}</span>
                    <span>·</span>
                    <span className={`font-semibold ${meta.color}`}>
                      {item.isRare ? 'هدية نادرة' : meta.ar}
                    </span>
                    <span>·</span>
                    <span className="text-[11px] text-slate-500">
                      {item.source === 'DEMO' ? 'Demo' : 'Live'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-200 break-words">
                    {item.summary}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
