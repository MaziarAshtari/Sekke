import { BlockSkeleton, HeaderSkeleton, ListSkeleton, LoadingPage, StatCardsSkeleton } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <StatCardsSkeleton />
      <div className="grid gap-4 lg:grid-cols-2">
        <BlockSkeleton height="h-56" />
        <ListSkeleton rows={6} />
      </div>
    </LoadingPage>
  );
}
