import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const instant = false;

type DashboardPageProps = {
  searchParams?: Promise<{
    mode?: string;
    sessionId?: string;
  }>;
};

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};

  return (
    <DashboardShell
      key={
        resolvedSearchParams.mode === "live"
          ? resolvedSearchParams.sessionId
            ? "live-session"
            : "live-pre-session"
          : "preview"
      }
      modeParam={resolvedSearchParams.mode}
    />
  );
}
