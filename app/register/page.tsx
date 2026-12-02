import AuthForm from "@/components/AuthForm";

export default function RegisterPage() {
  return (
    <main>
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">GET STARTED</p>
          <h1>Create account</h1>
          <p className="auth-intro">
            Create an account to save, manage and edit your RC track layouts.
          </p>
          <AuthForm mode="register" />
        </div>
      </section>
    </main>
  );
}
