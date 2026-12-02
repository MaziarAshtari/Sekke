import { BlockSkeleton, HeaderSkeleton, LoadingPage } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <BlockSkeleton height="h-48" />
    </LoadingPage>
  );
}
