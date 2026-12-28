"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="container-x py-24 text-center">
      <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
      <button type="button" onClick={reset} className="mt-4 cursor-pointer rounded-[4px] border border-line-strong px-4 py-2 text-sm">Try again</button>
    </div>
  );
}
