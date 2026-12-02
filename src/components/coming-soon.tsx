import { Construction } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";

/** Placeholder for pages delivered in later milestones. */
export function ComingSoon({ title, milestone, description }: { title: string; milestone: number; description: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <div className="rounded-2xl bg-muted p-4">
            <Construction className="size-8 text-primary" />
          </div>
          <p className="text-lg font-bold">در مرحلهٔ {milestone.toLocaleString("fa-IR")} ساخته می‌شود</p>
          <p className="max-w-md text-sm text-muted-foreground">{description}</p>
        </CardContent>
      </Card>
    </div>
  );
}
