import { Skeleton } from "@/components/ui/skeleton";
import { HeaderSkeleton, ListSkeleton, LoadingPage } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <Skeleton className="h-10 w-48 rounded-xl" />
      <ListSkeleton rows={8} />
    </LoadingPage>
  );
}
