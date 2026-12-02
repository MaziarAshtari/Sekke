import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockSkeleton, HeaderSkeleton, LoadingPage } from "@/components/page-skeleton";

export default function Loading() {
  return (
    <LoadingPage>
      <HeaderSkeleton />
      <Card>
        <CardContent className="flex flex-col items-center gap-6 py-10">
          <Skeleton className="size-64 rounded-full" />
          <Skeleton className="h-11 w-48" />
        </CardContent>
      </Card>
      <BlockSkeleton height="h-24" />
    </LoadingPage>
  );
}
