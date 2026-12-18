import React, { useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "jyotirmitra_activity_history";
const FILTERS = [
  { id: "all", label: "All activity" },
  { id: "reader", label: "Smart Reader" },
  { id: "explore", label: "Explore" },
  { id: "find-object", label: "Find Object" },
  { id: "assistant", label: "Voice Assistant" },
];
const META = {
  reader: { label: "Smart Reader", icon: "📖" },
  explore: { label: "Explore", icon: "🌿" },
  "find-object": { label: "Find Object", icon: "🔎" },
  assistant: { label: "Voice Assistant", icon: "🎙️" },
  emergency: { label: "Emergency", icon: "🆘" },
};

const loadHistory = () => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  }).format(date);
};

export default function History() {
  const [activities, setActivities] = useState(loadHistory);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const refresh = () => setActivities(loadHistory());
    const addActivity = (event) => {
      const item = event.detail;
      if (!item || typeof item !== "object") return;
      const type = META[item.type] ? item.type : "assistant";
      const record = {
        id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type,
        title: String(item.title || META[type].label),
        summary: String(item.summary || ""),
        prompt: String(item.prompt || ""),
        result: String(item.result || item.summary || ""),
        status: String(item.status || "Completed"),
        createdAt: item.createdAt || new Date().toISOString(),
      };
      const next = [record, ...loadHistory()].slice(0, 100);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setActivities(next);
    };
    window.addEventListener("storage", refresh);
    window.addEventListener("jyotirmitra:activity", addActivity);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("jyotirmitra:activity", addActivity);
    };
  }, []);

  const visible = useMemo(() => activities.filter((item) => {
    const matchesFilter = filter === "all" || item.type === filter;
    const query = search.trim().toLowerCase();
    const searchable = `${item.title} ${item.summary} ${item.prompt} ${item.result}`.toLowerCase();
    return matchesFilter && (!query || searchable.includes(query));
  }), [activities, filter, search]);

  const count = (type) => activities.filter((item) => item.type === type).length;

  const speak = (text) => {
    if (!text || !("speechSynthesis" in window)) {
      setNotice("Speech playback is unavailable in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
    setNotice("Reading activity aloud.");
  };

  const remove = (id) => {
    const next = activities.filter((item) => item.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setActivities(next);
    setNotice("Activity deleted.");
  };

  const clearAll = () => {
    if (!activities.length || !window.confirm("Clear all saved activity history? This cannot be undone.")) return;
    localStorage.removeItem(STORAGE_KEY);
    setActivities([]);
    setNotice("All activity history has been cleared.");
  };

  return (
    <main className="min-h-[calc(100vh-80px)] bg-[#F7F3ED] px-4 py-4 text-[#30223E] sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#187F78]">Your journey with JyotirMitra</p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Activity History</h1>
            <p className="mt-1 text-sm text-[#716779]">Your previous readings, scene scans and conversations — all in one place.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-[#655B6D] shadow-sm">{activities.length} saved</span>
            {activities.length > 0 && (
              <button onClick={clearAll} className="rounded-xl border border-[#E6CDD1] bg-white px-3 py-2 text-xs font-bold text-[#A83D50] transition hover:bg-[#FFF4F5]">
                Clear all
              </button>
            )}
          </div>
        </header>

        <section className="grid grid-cols-3 gap-3" aria-label="Activity summary">
          {[
            { label: "Total activities", value: activities.length, icon: "◷", tint: "bg-[#EEE7F2]", color: "text-[#51405F]" },
            { label: "Smart Reader", value: count("reader"), icon: "▤", tint: "bg-[#E9F2ED]", color: "text-[#187F78]" },
            { label: "Explore scans", value: count("explore"), icon: "◎", tint: "bg-[#F8ECE7]", color: "text-[#A66A49]" },
          ].map((stat) => (
            <div key={stat.label} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E9E0E9] bg-white px-3 py-3 shadow-[0_4px_14px_rgba(48,34,62,0.04)] sm:px-4">
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl sm:flex ${stat.tint} ${stat.color}`} aria-hidden="true">{stat.icon}</span>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium text-[#807587] sm:text-xs">{stat.label}</p>
                <p className="mt-0.5 text-2xl font-extrabold leading-none tabular-nums">{stat.value}</p>
              </div>
            </div>
          ))}
        </section>

        <section className="overflow-hidden rounded-3xl border border-[#E7DEE8] bg-white shadow-[0_10px_28px_rgba(48,34,62,0.06)]">
          <div className="flex flex-col gap-3 border-b border-[#F0EAF1] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h2 className="text-lg font-bold">Recent activity</h2>
              <p className="text-xs text-[#807587]">Find a previous task or listen to its result again.</p>
            </div>
            <label className="flex w-full items-center gap-2 rounded-xl border border-[#E5DCE8] bg-[#FCFAFD] px-3 py-2 sm:max-w-xs">
              <span className="text-[#8B7F91]" aria-hidden="true">⌕</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search history..." className="w-full bg-transparent text-sm outline-none placeholder:text-[#A49AA8]" aria-label="Search activity history" />
            </label>
          </div>

          <div className="flex gap-2 overflow-x-auto border-b border-[#F0EAF1] px-4 py-3 sm:px-5" role="tablist" aria-label="Filter activity type">
            {FILTERS.map((item) => (
              <button key={item.id} role="tab" aria-selected={filter === item.id} onClick={() => setFilter(item.id)} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition ${filter === item.id ? "bg-[#187F78] text-white shadow-sm" : "bg-[#F3EFF5] text-[#665B70] hover:bg-[#EAE2EE]"}`}>
                {item.label}
              </button>
            ))}
          </div>

          <div className="max-h-[min(43vh,390px)] min-h-[190px] overflow-y-auto p-3 sm:p-4" aria-live="polite">
            {visible.length > 0 ? (
              <div className="grid gap-2">
                {visible.map((item) => {
                  const meta = META[item.type] || META.assistant;
                  const spoken = [item.title, item.prompt && `You asked: ${item.prompt}`, item.result || item.summary].filter(Boolean).join(". ");
                  return (
                    <article key={item.id} className="flex items-center gap-3 rounded-2xl border border-[#EEE8F0] bg-[#FEFDFE] px-3 py-3 transition hover:border-[#D9CEDF]">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0EAF3] text-xl" aria-hidden="true">{meta.icon}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-bold">{item.title || meta.label}</h3>
                          <span className="rounded-full bg-[#E8F2EC] px-2 py-0.5 text-[10px] font-bold text-[#187F78]">{item.status || "Completed"}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#8A7F90]">{meta.label} · {formatDate(item.createdAt)}</p>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#665B70]">{item.summary || item.result || item.prompt || "Activity saved."}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button onClick={() => speak(spoken)} className="rounded-lg p-2 text-[#187F78] hover:bg-[#EAF4F0]" aria-label={`Read aloud ${item.title || meta.label}`} title="Read aloud">🔊</button>
                        <button onClick={() => remove(item.id)} className="rounded-lg p-2 text-[#A83D50] hover:bg-[#FFF0F1]" aria-label={`Delete ${item.title || meta.label}`} title="Delete">×</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="flex min-h-[180px] flex-col items-center justify-center px-4 py-5 text-center">
                <span className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F0EAF3] text-2xl" aria-hidden="true">🕘</span>
                <h3 className="text-base font-bold">{activities.length === 0 ? "Your history starts here" : "No matching activities"}</h3>
                <p className="mt-1 max-w-md text-xs leading-5 text-[#807587]">
                  {activities.length === 0 ? "Complete a task in Smart Reader, Explore or Find Object and its saved activity will appear here." : "Try another search or choose a different filter."}
                </p>
                {(search || filter !== "all") && <button onClick={() => { setSearch(""); setFilter("all"); }} className="mt-2 text-xs font-bold text-[#187F78] underline">Show all activity</button>}
              </div>
            )}
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#807587]">
          <p><span className="font-bold text-[#51445D]">Privacy:</span> Records stay in this browser on this device. Images and audio recordings are not saved here.</p>
          <p role="status" aria-live="polite">{notice}</p>
        </footer>
      </div>
    </main>
  );
}
