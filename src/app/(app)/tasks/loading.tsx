import { BlockSkeleton, HeaderSkeleton, LoadingPage } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <BlockSkeleton height="h-28" />
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <BlockSkeleton key={i} height="h-24" />
        ))}
      </div>
    </LoadingPage>
  );
}
