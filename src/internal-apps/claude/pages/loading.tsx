import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const keys = (count: number) => Array.from({ length: count }, (_, i) => i);

export function PlansLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading plans">
      <div>
        <Skeleton className="h-8 w-72 max-w-full" />
        <Skeleton className="mt-2 h-10 w-full max-w-2xl" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {keys(2).map((key) => (
          <Card key={key}>
            <CardContent className="space-y-5">
              <Skeleton className="h-12 w-56 max-w-full" />
              <Skeleton className="h-10 w-40" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-4 w-64 max-w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="space-y-4 border-t pt-6">
        <Skeleton className="h-5 w-28" />
        <div className="grid gap-6 md:grid-cols-3">
          {keys(3).map((key) => (
            <Skeleton key={key} className="h-16 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ConfirmLoading() {
  return (
    <div
      className="mx-auto max-w-2xl space-y-6"
      role="status"
      aria-label="Loading plan details"
    >
      <Skeleton className="h-8 w-64 max-w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

export function PricesLoading() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading prices">
      <div>
        <Skeleton className="h-8 w-32" />
        <Skeleton className="mt-2 h-5 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {keys(2).map((key) => (
          <Skeleton key={key} className="h-44 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {keys(10).map((key) => (
          <Skeleton key={key} className="h-16 w-full" />
        ))}
      </div>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function SettingsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading settings">
      <div>
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-2 h-5 w-80 max-w-full" />
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        {keys(6).map((key) => (
          <Skeleton key={key} className="h-24 w-full" />
        ))}
      </div>
      <Skeleton className="h-60 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-11 w-32" />
    </div>
  );
}

function SeatsHeaderLoading() {
  return (
    <div className="space-y-4">
      <div>
        <Skeleton className="h-8 w-52" />
        <Skeleton className="mt-2 h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

export function SeatsLoading() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading seats">
      <SeatsHeaderLoading />
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-44 w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        {keys(2).map((key) => (
          <Skeleton key={key} className="h-24 w-full" />
        ))}
      </div>
    </div>
  );
}

export function MembersLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading members">
      <SeatsHeaderLoading />
      <Skeleton className="h-11 w-48" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

export function MemberLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading member">
      <Skeleton className="h-11 w-44" />
      <Skeleton className="h-14 w-72 max-w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-11 w-32" />
    </div>
  );
}
