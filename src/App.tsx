import { lazy, Suspense } from 'react';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/BrandMark';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ChristmasThemeProvider } from './components/ChristmasTheme';
import { ToastStack } from './components/ToastStack';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';

const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen })),
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal })),
);

function CampusSplash() {
  return (
    <div className="min-h-[100dvh] campus-canvas-bg flex items-center justify-center p-6">
      <div className="flex flex-col items-center gap-3 animate-campus-fade">
        <BrandMark size="lg" />
        <div className="w-28 h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div className="w-1/2 h-full rounded-full campus-brand-gradient campus-skeleton" />
        </div>
      </div>
    </div>
  );
}

function CampuslyRoot() {
  const { authReady, authUser, profile, needsOnboarding, isPasswordRecovery } = useAuth();

  if (!authReady) {
    return <CampusSplash />;
  }

  if (!authUser || !profile || isPasswordRecovery) {
    return (
      <Suspense fallback={<CampusSplash />}>
        <AuthScreen />
      </Suspense>
    );
  }

  return (
    <>
      <AppShell />
      {needsOnboarding && (
        <Suspense fallback={null}>
          <OnboardingModal />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ChristmasThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <CampuslyRoot />
              <ToastStack />
              <OfflineIndicator />
            </AuthProvider>
          </ToastProvider>
        </ChristmasThemeProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
