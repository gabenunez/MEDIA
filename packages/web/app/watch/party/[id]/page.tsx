import { Suspense } from "react";
import { pageMetadataTitle } from "@/lib/document-title";
import { WatchLoadingSkeleton } from "@/lib/route-loading";
import { WatchPartyJoin } from "./join";

export const metadata = {
  title: pageMetadataTitle("Watch party"),
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function WatchPartyPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<WatchLoadingSkeleton />}>
      <Party params={params} />
    </Suspense>
  );
}

async function Party({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WatchPartyJoin key={id} id={id} />;
}
