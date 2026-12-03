import { AuthShell } from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/RegisterForm";

export default function RegisterPage() {
  return (
    <AuthShell
      title="Create your account"
      subtitle="Set up FocusMirror to start personalized attention tracking and session support."
      alternateCtaText="Already have an account?"
      alternateCtaHref="/login"
      alternateCtaLabel="Sign in"
    >
      <RegisterForm />
    </AuthShell>
  );
}
