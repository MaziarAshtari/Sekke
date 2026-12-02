import { BlockSkeleton, HeaderSkeleton, LoadingPage } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <BlockSkeleton height="h-16" />
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <BlockSkeleton key={i} height="h-40" />
        ))}
      </div>
    </LoadingPage>
  );
}
