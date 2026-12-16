import { Analytics } from '@vercel/analytics/react';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OnboardingModal } from './components/OnboardingModal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';

function CampuslyRoot() {
  const { authReady, authUser, profile, needsOnboarding, isPasswordRecovery } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="font-display text-2xl font-bold text-[#121417] dark:text-white">Campusly</p>
          <p className="text-xs text-slate-500">Loading your campus...</p>
        </div>
      </div>
    );
  }

  if (!authUser || !profile || isPasswordRecovery) {
    return <AuthScreen />;
  }

  return (
    <>
      <AppShell />
      {needsOnboarding && <OnboardingModal />}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <CampuslyRoot />
          <OfflineIndicator />
          <Analytics />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
