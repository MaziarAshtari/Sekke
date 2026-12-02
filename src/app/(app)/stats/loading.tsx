import { BlockSkeleton, HeaderSkeleton, LoadingPage, StatCardsSkeleton } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <StatCardsSkeleton />
      <BlockSkeleton height="h-10" />
      <BlockSkeleton height="h-72" />
      <div className="grid gap-4 lg:grid-cols-2">
        <BlockSkeleton height="h-72" />
        <BlockSkeleton height="h-72" />
        <BlockSkeleton height="h-72" />
        <BlockSkeleton height="h-72" />
      </div>
      <BlockSkeleton height="h-32" />
    </LoadingPage>
  );
}
