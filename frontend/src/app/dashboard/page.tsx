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
      modeParam={resolvedSearchParams.mode}
      sessionIdParam={resolvedSearchParams.sessionId}
    />
  );
}
