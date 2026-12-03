import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";

export const instant = false;

type LoginPageProps = {
  searchParams?: Promise<{
    reason?: string;
    redirect?: string;
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolved = searchParams ? await searchParams : {};

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to continue your focus sessions and real-time cognitive dashboard."
      alternateCtaText="New to FocusMirror?"
      alternateCtaHref="/register"
      alternateCtaLabel="Create an account"
    >
      <LoginForm reason={resolved.reason} redirectTo={resolved.redirect} />
    </AuthShell>
  );
}
