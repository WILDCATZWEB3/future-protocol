import Link from "next/link";
export default function NotFound() {
  return (
    <div className="container-x py-24 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-2 text-2xl font-semibold">This page doesn't exist</h1>
      <Link href="/explore" className="mt-4 inline-block text-sm text-accent hover:underline">Explore tokens</Link>
    </div>
  );
}
