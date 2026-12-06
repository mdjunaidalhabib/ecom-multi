"use client";

// "আমার প্ল্যান" পেজ (components/Plan.jsx) লোড হওয়ার সময় — আসল পেজের মতোই
// লেআউট: হেডার → ডেভেলপার কার্ড → বর্তমান প্ল্যান → Fraud Checker → সব প্ল্যান

const Bar = ({ className = "" }) => (
  <div className={`rounded bg-gray-200 dark:bg-slate-700 ${className}`} />
);

/** Fraud Checker add-on কার্ড — Plan পেজ ও FraudAddonCard-এর নিজের লোডিংয়ে */
export function FraudAddonSkeleton() {
  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm animate-pulse">
      <div className="flex items-center gap-3 border-b border-gray-100 dark:border-slate-700/60 p-4">
        <div className="h-11 w-11 shrink-0 rounded-2xl bg-gray-200 dark:bg-slate-700" />
        <div className="flex-1 space-y-2">
          <Bar className="h-2.5 w-14" />
          <Bar className="h-4 w-44" />
        </div>
        <Bar className="h-6 w-24 rounded-full" />
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border border-gray-100 dark:border-slate-700/60 p-3 space-y-2">
            <Bar className="h-2.5 w-20" />
            <Bar className="h-6 w-28" />
            <Bar className="h-2 w-full rounded-full" />
            <Bar className="h-2.5 w-3/4" />
          </div>
        ))}
      </div>
      <div className="mx-4 mb-4 flex items-center gap-3 rounded-xl border border-gray-100 dark:border-slate-700/60 p-3">
        <div className="h-8 w-8 shrink-0 rounded-lg bg-gray-200 dark:bg-slate-700" />
        <div className="flex-1 space-y-2">
          <Bar className="h-3.5 w-32" />
          <Bar className="h-2.5 w-full" />
        </div>
        <Bar className="h-6 w-11 rounded-full" />
      </div>
    </section>
  );
}

export default function PlanSkeleton() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 px-3 py-4 sm:p-4 md:p-6" aria-busy="true" aria-label="লোড হচ্ছে">
      <div className="mx-auto max-w-4xl">
        <div className="animate-pulse">
          {/* হেডার */}
          <div className="mb-6 space-y-2">
            <Bar className="h-3 w-16" />
            <Bar className="h-7 w-40" />
            <Bar className="h-4 w-full max-w-md" />
          </div>

          {/* ডেভেলপার কন্টাক্ট কার্ড */}
          <section className="mb-6 rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3.5">
                <div className="h-11 w-11 shrink-0 rounded-2xl bg-gray-200 dark:bg-slate-700" />
                <div className="flex-1 space-y-2">
                  <Bar className="h-2.5 w-28" />
                  <Bar className="h-4 w-56 max-w-full" />
                  <Bar className="h-3 w-72 max-w-full" />
                  <Bar className="h-3 w-60 max-w-full" />
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <Bar className="h-8 w-28 rounded-xl" />
                <Bar className="h-8 w-28 rounded-xl" />
                <Bar className="h-8 w-16 rounded-xl" />
              </div>
            </div>
          </section>

          {/* বর্তমান প্ল্যান */}
          <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
            <div className="flex items-center gap-3 border-b border-gray-100 dark:border-slate-700/60 p-4">
              <div className="h-11 w-11 shrink-0 rounded-2xl bg-gray-200 dark:bg-slate-700" />
              <div className="flex-1 space-y-2">
                <Bar className="h-4 w-28" />
                <Bar className="h-6 w-20 rounded-full" />
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Bar className="h-3 w-32" />
                <Bar className="h-2.5 w-24" />
                <Bar className="h-6 w-20 rounded-full" />
              </div>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2">
              {Array.from({ length: 12 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-3"
                >
                  <Bar className={`h-3.5 ${i % 3 === 0 ? "w-36" : i % 3 === 1 ? "w-24" : "w-32"}`} />
                  <Bar className="h-4 w-4 rounded-full" />
                </div>
              ))}
            </div>
          </section>
        </div>

        <FraudAddonSkeleton />

        {/* সব প্ল্যান তুলনা */}
        <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm animate-pulse">
          <div className="space-y-2 border-b border-gray-100 dark:border-slate-700/60 p-4">
            <Bar className="h-4 w-40" />
            <Bar className="h-3 w-64 max-w-full" />
          </div>
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-2xl border border-gray-100 dark:border-slate-700/60 p-4 space-y-3">
                <Bar className="h-5 w-24" />
                <Bar className="h-3 w-full" />
                <div className="space-y-2 pt-1">
                  {Array.from({ length: 6 }).map((_, j) => (
                    <div key={j} className="flex items-center gap-2">
                      <Bar className="h-3.5 w-3.5 rounded-full" />
                      <Bar className={`h-3 ${j % 2 ? "w-28" : "w-36"}`} />
                    </div>
                  ))}
                </div>
                <Bar className="h-9 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
