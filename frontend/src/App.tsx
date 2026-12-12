import { Toaster } from "react-hot-toast";
import { QueryProvider } from "@/shared/providers";
import { AuthProvider } from "@/features/auth";
import { AppRouter } from "@/routes/AppRouter";
import { ErrorBoundary } from "@/shared/components/feedback/ErrorBoundary";

function App() {
  return (
    <ErrorBoundary>
      <QueryProvider>
        <AuthProvider>
          <AppRouter />
          <Toaster position="top-right" />
        </AuthProvider>
      </QueryProvider>
    </ErrorBoundary>
  );
}

export default App;
