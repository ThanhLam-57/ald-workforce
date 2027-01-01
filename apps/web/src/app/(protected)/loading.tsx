export default function ProtectedLoading() {
  return (
    <div aria-busy="true" aria-label="Đang tải nội dung" className="animate-pulse">
      <div className="h-9 w-72 max-w-full rounded-lg bg-slate-200" />
      <div className="mt-5 h-11 w-[32rem] max-w-full rounded-lg bg-slate-100" />
      <div className="mt-6 space-y-3 border-t border-slate-200 pt-4">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="h-8 rounded bg-slate-100" key={index} />
        ))}
      </div>
      <span className="sr-only">Đang tải dữ liệu trong phạm vi của bạn…</span>
    </div>
  );
}
