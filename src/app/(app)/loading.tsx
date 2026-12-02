import { BlockSkeleton, HeaderSkeleton, LoadingPage, StatCardsSkeleton } from "@/components/page-skeleton";

/** Dashboard (and fallback for any page without its own loading state). */
export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <div className="grid gap-4 lg:grid-cols-3">
        <BlockSkeleton height="h-40" className="lg:col-span-2" />
        <BlockSkeleton height="h-40" />
      </div>
      <StatCardsSkeleton />
      <BlockSkeleton height="h-12" />
    </LoadingPage>
  );
}
