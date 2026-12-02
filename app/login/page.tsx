import AuthForm from "@/components/AuthForm";

export default function LoginPage() {
  return (
    <main>
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">WELCOME BACK</p>
          <h1>Login</h1>
          <p className="auth-intro">
            Sign in to access your saved RC track designs.
          </p>
          <AuthForm mode="login" />
        </div>
      </section>
    </main>
  );
}
