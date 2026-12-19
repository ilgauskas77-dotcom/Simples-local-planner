import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Phone,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
import type { PublicSchedulePayload, SiteDetail } from '../types/schedule';
import { fetchPublicSchedule } from '../utils/api';
import {
  formatUkCityShort,
  formatWeekCommencing,
  getCellToneClass,
  getWeekDays,
  lookupSiteDetail,
  makeCellKey,
} from '../utils/scheduleUtils';

interface ReadOnlyCrewViewProps {
  shareToken: string;
  onExitToSignIn: () => void;
}

function extractPhoneHref(contact?: string): string | null {
  if (!contact) return null;
  const match = contact.match(/(\+?\d[\d\s()-]{6,}\d)/);
  if (!match) return null;
  const digits = match[1].replace(/[^\d+]/g, '');
  return digits.length >= 7 ? `tel:${digits}` : null;
}

function buildMapsUrl(siteName: string, postcode?: string): string {
  const query = postcode ? `${postcode}, UK` : siteName.replace(/\s*\+\d+.*$/, '').trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export const ReadOnlyCrewView: React.FC<ReadOnlyCrewViewProps> = ({
  shareToken,
  onExitToSignIn,
}) => {
  const [data, setData] = useState<PublicSchedulePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('all');
  const [selectedSite, setSelectedSite] = useState<{ name: string; detail?: SiteDetail } | null>(
    null
  );
  const [copiedPostcode, setCopiedPostcode] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchPublicSchedule(shareToken);
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shared schedule.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareToken]);

  const days = useMemo(() => (data ? getWeekDays(data.weekStart) : []), [data]);

  const filteredEmployees = useMemo(() => {
    if (!data) return [];
    if (selectedEmpId === 'all') return data.employees;
    return data.employees.filter((e) => e.id === selectedEmpId);
  }, [data, selectedEmpId]);

  const handleCopyPostcode = async (postcode: string) => {
    try {
      await navigator.clipboard.writeText(postcode);
      setCopiedPostcode(true);
      window.setTimeout(() => setCopiedPostcode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const selectedPhoneHref = extractPhoneHref(selectedSite?.detail?.contact);

  return (
    <div className="min-h-screen bg-[#EEF1F5] flex flex-col">
      <header className="bg-[#343E46] text-white px-3 sm:px-4 py-3 border-b border-[#47535D] shadow-sm">
        <div className="max-w-[1100px] mx-auto flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/apple-touch-icon.png?v=4"
              alt="Simples"
              className="w-9 h-9 rounded-lg border border-white/15 bg-[#222B33] shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate uppercase tracking-tight">
                Simples · Crew View
              </div>
              <div className="text-[11px] text-[#7DD3FC] font-semibold truncate">
                {data
                  ? `w/c ${formatWeekCommencing(data.weekStart)}`
                  : 'Loading schedule...'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh schedule"
              className="h-10 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onExitToSignIn}
              className="h-10 px-3 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold transition-colors whitespace-nowrap"
            >
              Open Editor
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-2.5 sm:px-6 py-3 sm:py-4 max-w-[1100px] w-full mx-auto space-y-3">
        {loading && !data ? (
          <div className="bg-white rounded-2xl border border-[#DCE2E8] p-8 text-center text-sm font-semibold text-[#64748B]">
            Loading weekly crew schedule...
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
            <div className="text-sm font-bold text-rose-900">{error}</div>
            <button
              type="button"
              onClick={onExitToSignIn}
              className="h-10 px-4 rounded-xl bg-[#343E46] text-white text-xs font-bold"
            >
              Back to Schedule
            </button>
          </div>
        ) : data ? (
          <>
            {/* Worker Quick Filter */}
            <div className="bg-white rounded-xl border border-[#DCE2E8] p-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedEmpId('all')}
                className={`h-10 px-3.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                  selectedEmpId === 'all'
                    ? 'bg-[#343E46] text-white'
                    : 'bg-[#F8FAFC] text-[#475569] hover:text-[#1E252B] border border-[#E2E8F0]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>All ({data.employees.length})</span>
              </button>
              {data.employees.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setSelectedEmpId(emp.id)}
                  className={`h-10 px-3 rounded-lg text-xs font-bold uppercase flex items-center gap-1 shrink-0 transition-colors ${
                    selectedEmpId === emp.id
                      ? 'bg-[#00AEEF] text-white'
                      : 'bg-[#F8FAFC] text-[#1E252B] hover:border-[#00AEEF] border border-[#E2E8F0]'
                  }`}
                >
                  <User className="w-3 h-3 opacity-70" />
                  <span>{emp.name}</span>
                </button>
              ))}
            </div>

            {/* Site Detail Card with Copy Postcode, Maps, and Tap-to-Call */}
            {selectedSite && (
              <div className="bg-white rounded-xl border-2 border-[#00AEEF] p-3.5 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#00AEEF] shrink-0" />
                      <span className="text-sm font-extrabold text-[#1E252B]">
                        {selectedSite.name}
                      </span>
                    </div>
                    {selectedSite.detail ? (
                      <div className="text-xs text-[#475569] space-y-0.5">
                        {selectedSite.detail.postcode && (
                          <div>
                            Postcode:{' '}
                            <strong className="text-[#1E252B] font-mono-num">
                              {selectedSite.detail.postcode}
                            </strong>
                          </div>
                        )}
                        {selectedSite.detail.contact && (
                          <div>
                            Contact:{' '}
                            <strong className="text-[#1E252B]">
                              {selectedSite.detail.contact}
                            </strong>
                          </div>
                        )}
                        {selectedSite.detail.notes && (
                          <div>Note: {selectedSite.detail.notes}</div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-[#64748B]">
                        No postcode or site notes saved for this location yet.
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSite(null)}
                    className="h-9 px-3 rounded-lg border border-[#DCE2E8] text-xs font-semibold text-[#64748B] shrink-0"
                  >
                    Close
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedSite.detail?.postcode && (
                    <button
                      type="button"
                      onClick={() => void handleCopyPostcode(selectedSite.detail!.postcode!)}
                      className="h-10 px-3.5 rounded-lg bg-[#00AEEF] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      {copiedPostcode ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>Copy Postcode</span>
                        </>
                      )}
                    </button>
                  )}

                  <a
                    href={buildMapsUrl(selectedSite.name, selectedSite.detail?.postcode)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-10 px-3.5 rounded-lg border border-[#DCE2E8] bg-[#F8FAFC] hover:bg-slate-100 text-[#1E252B] text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#00AEEF]" />
                    <span>Open in Maps</span>
                  </a>

                  {selectedPhoneHref && (
                    <a
                      href={selectedPhoneHref}
                      className="h-10 px-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call Site</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Mobile Vertical Cards (zero horizontal scrolling on phones) */}
            <div className="md:hidden space-y-2.5">
              {filteredEmployees.map((emp) => (
                <section
                  key={emp.id}
                  className="bg-white border border-[#DCE2E8] rounded-xl overflow-hidden shadow-xs"
                >
                  <div className="px-3.5 py-2.5 bg-[#343E46] text-white flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase tracking-wide">
                      {emp.name}
                    </span>
                    <span className="text-[10.5px] font-mono-num text-white/75">
                      w/c {formatWeekCommencing(data.weekStart)}
                    </span>
                  </div>
                  <div className="divide-y divide-[#EEF1F5]">
                    {days.map((day) => {
                      const key = makeCellKey(emp.id, day.key);
                      const val = (data.cells[key] || '').trim();
                      const tone = getCellToneClass(val);
                      const isWeekend =
                        day.shortDay.toUpperCase() === 'SAT' ||
                        day.shortDay.toUpperCase() === 'SUN';
                      const detail = val ? lookupSiteDetail(val, data.siteDetails) : undefined;

                      return (
                        <div
                          key={day.key}
                          className={`flex items-center justify-between gap-3 px-3.5 min-h-[46px] ${
                            val ? tone : isWeekend ? 'bg-emerald-50/55' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-baseline gap-2 shrink-0">
                            <span
                              className={`text-xs font-extrabold w-9 ${
                                isWeekend ? 'text-[#2C4B3E]' : 'text-[#475569]'
                              }`}
                            >
                              {day.shortDay}
                            </span>
                            <span className="text-[11px] font-mono-num text-[#64748B]">
                              {day.dateLabel}
                            </span>
                          </div>

                          {val ? (
                            <button
                              type="button"
                              onClick={() => setSelectedSite({ name: val, detail })}
                              className="flex-1 min-w-0 py-2 flex items-center justify-end gap-1.5 text-right"
                            >
                              <span className="text-sm font-bold truncate">
                                {formatUkCityShort(val)}
                              </span>
                              <MapPin
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  detail?.postcode ? 'text-[#00AEEF]' : 'opacity-35'
                                }`}
                              />
                            </button>
                          ) : (
                            <span className="text-xs text-[#94A3B8] font-medium">—</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

            {/* Tablet / Desktop Table View */}
            <div className="hidden md:block bg-white border border-[#DCE2E8] shadow-md overflow-hidden rounded-xl">
              <div className="h-[5px] w-full bg-[#00AEEF]" />
              <div className="p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#DCE2E8]">
                  <h1 className="text-xl font-extrabold uppercase text-[#2B333A]">
                    WEEKLY CREW LOCATIONS
                  </h1>
                  <div className="text-xs text-[#64748B] font-medium">
                    Prepared by <strong className="text-[#1E252B]">{data.preparedBy}</strong>
                  </div>
                </div>

                <div className="mt-3 border border-[#CFD7DF] overflow-x-auto">
                  <table className="w-full border-collapse table-fixed">
                    <thead>
                      <tr className="bg-[#343E46] text-white">
                        <th className="w-[150px] text-left px-3 py-2 text-[11px] font-bold uppercase border-r border-[#47535D]">
                          CREW
                        </th>
                        {days.map((day) => {
                          const isWeekend =
                            day.shortDay.toUpperCase() === 'SAT' ||
                            day.shortDay.toUpperCase() === 'SUN';
                          return (
                            <th
                              key={day.key}
                              className={`text-left px-2.5 py-2 text-[11px] font-bold border-r last:border-r-0 ${
                                isWeekend
                                  ? 'bg-[#2C4B3E] border-[#3F6555]'
                                  : 'border-[#47535D]'
                              }`}
                            >
                              <div>{day.shortDay}</div>
                              <div
                                className={`font-mono-num font-medium text-[10px] ${
                                  isWeekend ? 'text-emerald-100/90' : 'text-white/80'
                                }`}
                              >
                                {day.dateLabel}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEmployees.map((emp) => (
                        <tr key={emp.id} className="border-b border-[#E2E8F0] last:border-b-0">
                          <th className="bg-white text-left px-3 py-2.5 text-xs font-bold uppercase text-[#2B333A] border-r border-[#D9E0E6]">
                            {emp.name}
                          </th>
                          {days.map((day) => {
                            const key = makeCellKey(emp.id, day.key);
                            const val = (data.cells[key] || '').trim();
                            const tone = getCellToneClass(val);
                            const isWeekend =
                              day.shortDay.toUpperCase() === 'SAT' ||
                              day.shortDay.toUpperCase() === 'SUN';
                            const detail = val ? lookupSiteDetail(val, data.siteDetails) : undefined;
                            return (
                              <td
                                key={day.key}
                                className={`border-r last:border-r-0 border-[#E2E8F0] px-2 py-2 ${
                                  val ? tone : isWeekend ? 'bg-emerald-50/65' : ''
                                }`}
                              >
                                {val ? (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedSite({ name: val, detail })}
                                    className="w-full text-left flex items-center justify-between gap-1 group"
                                  >
                                    <span className="text-xs font-semibold truncate group-hover:underline">
                                      {formatUkCityShort(val)}
                                    </span>
                                    {detail?.postcode && (
                                      <MapPin className="w-3 h-3 text-[#00AEEF] shrink-0" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="text-xs text-[#94A3B8]">—</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#00AEEF]" /> Tap location for Postcode, Maps &amp; contact details
                  </span>
                  {data.updatedAt && (
                    <span>Updated: {new Date(data.updatedAt).toLocaleString()}</span>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
};
