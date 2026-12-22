import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Routes, Route } from 'react-router-dom';
import PageLayout from './components/PageLayout';
import LoadingScreen from './components/LoadingScreen';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { judgesApi } from './api/judges';
import { ConfirmProvider } from './hooks/useConfirm';
import { MusicProvider } from './components/MusicProvider';
import ErrorBoundary from './components/ErrorBoundary';
import TabAttention from './components/TabAttention';
import LandingPage from './pages/LandingPage';
import Login from './pages/Login';
import Register from './pages/Register';
import DocsPage from './pages/DocsPage';
import RubricsPage from './pages/RubricsPage';
import SupportPage from './pages/SupportPage';
import TermsPage from './pages/TermsPage';
import PrivacyPage from './pages/PrivacyPage';
import PrivateRoute from './components/PrivateRoute';
import PermissionRoute from './components/PermissionRoute';
import SuperAdminRoute from './components/SuperAdminRoute';

import ZethetaDone from './pages/ZethetaDone';
import TermsGate from './components/TermsGate';
import NotFound from './pages/NotFound';
import RouteHead from './seo/RouteHead';

// Signed-in screens load on demand, so the home page and other public pages
// download only the code they need.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Hackathons = lazy(() => import('./pages/Hackathons'));
const CreateHackathon = lazy(() => import('./pages/CreateHackathon'));
const HackathonDetail = lazy(() => import('./pages/HackathonDetail'));
const HackathonTeams = lazy(() => import('./pages/HackathonTeams'));
const EditHackathon = lazy(() => import('./pages/EditHackathon'));
const HackathonRounds = lazy(() => import('./pages/HackathonRounds'));
const InterviewRound = lazy(() => import('./pages/InterviewRound'));
const InterviewResult = lazy(() => import('./pages/InterviewResult'));
const Submit = lazy(() => import('./pages/Submit'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const PublicLeaderboard = lazy(() => import('./pages/PublicLeaderboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const SuperadminSettings = lazy(() => import('./pages/SuperadminSettings'));
const ApiDocsPage = lazy(() => import('./pages/ApiDocsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const HackathonReportPage = lazy(() => import('./pages/HackathonReportPage'));
const TeamReportPage = lazy(() => import('./pages/TeamReportPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const ChangePassword = lazy(() => import('./pages/ChangePassword'));
const PlayGame = lazy(() => import('./pages/PlayGame'));
const AdminGames = lazy(() => import('./pages/AdminGames'));
const AdminSupport = lazy(() => import('./pages/AdminSupport'));
const AdminDuplicates = lazy(() => import('./pages/AdminDuplicates'));
const AdminUserGames = lazy(() => import('./pages/AdminUserGames'));
const JudgeSetup = lazy(() => import('./pages/judge/JudgeSetup'));
const JudgeDashboard = lazy(() => import('./pages/judge/JudgeDashboard'));
const JudgeHackathons = lazy(() => import('./pages/judge/JudgeHackathons'));
const JudgeReports = lazy(() => import('./pages/judge/JudgeReports'));
const JudgeProfile = lazy(() => import('./pages/judge/JudgeProfile'));

/** Judges get the judges' panel at the same addresses everyone else uses. */
function ForJudges({ judge, other }: { judge: React.ReactNode; other: React.ReactNode }) {
  const { user } = useAuth();
  return <>{user?.role === 'judge' ? judge : other}</>;
}

/** A judge who hasn't finished (or skipped) setup starts there. */
function JudgeHome() {
  const { user } = useAuth();
  const [state, setState] = useState<'wait' | 'setup' | 'ok'>(user?.role === 'judge' ? 'wait' : 'ok');
  useEffect(() => {
    if (user?.role !== 'judge') return;
    if (sessionStorage.getItem('judgeSetupSkipped')) {
      setState('ok');
      return;
    }
    judgesApi.me().then((r) => setState(r.data.setup_done_at ? 'ok' : 'setup')).catch(() => setState('ok'));
  }, [user?.role]);
  if (user?.role !== 'judge') return <Dashboard />;
  if (state === 'wait') return pageFallback;
  return state === 'setup' ? <Navigate to="/judge/setup" replace /> : <JudgeDashboard />;
}

const pageFallback = (
  <PageLayout className="flex items-center justify-center">
    <LoadingScreen message="Loading..." />
  </PageLayout>
);

function App() {
  return (
    <ErrorBoundary>
      <MusicProvider>
          <AuthProvider>
            <ConfirmProvider>
              <TabAttention />
              <RouteHead />
              <TermsGate />
              <Suspense fallback={pageFallback}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
                <Route path="/public/leaderboard/:id" element={<PublicLeaderboard />} />
              {/* Hackathon pages are public; actions inside them ask visitors to log in. */}
              <Route path="/hackathons/:id" element={<HackathonDetail />} />
              <Route path="/hackathons/:partner/:number" element={<HackathonDetail />} />
                <Route path="/docs" element={<DocsPage />} />
                <Route path="/rubrics" element={<RubricsPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/auth/zetheta/done" element={<ZethetaDone />} />
                {/* Public: anyone can play as a guest; signed-in players can also save scores. */}
                <Route path="/play/:slug" element={<PlayGame />} />
                <Route element={<PrivateRoute />}>
                  <Route path="/dashboard" element={<JudgeHome />} />
                  <Route path="/judge/setup" element={<JudgeSetup />} />
                  <Route path="/profile" element={<ForJudges judge={<JudgeProfile />} other={<ProfilePage />} />} />
                  <Route path="/change-password" element={<ChangePassword />} />
                  <Route element={<PermissionRoute feature="view_api_docs" />}>
                    <Route path="/api-docs" element={<ApiDocsPage />} />
                  </Route>
                  <Route element={<PermissionRoute feature="view_reports" />}>
                    <Route path="/reports" element={<ForJudges judge={<JudgeReports />} other={<ReportsPage />} />} />
                    <Route path="/reports/hackathon/:id" element={<HackathonReportPage />} />
                    <Route path="/reports/submission/:id" element={<TeamReportPage />} />
                  </Route>
                  <Route element={<PermissionRoute feature="edit_hackathon" />}>
                    <Route path="/hackathons/:id/edit" element={<EditHackathon />} />
                    <Route path="/hackathons/:id/rounds" element={<HackathonRounds />} />
                  </Route>
                  <Route element={<PermissionRoute feature="create_hackathon" />}>
                    <Route path="/hackathons/new" element={<CreateHackathon />} />
                  </Route>
                  <Route path="/admin" element={<PermissionRoute feature="view_admin_panel" />}>
                    <Route index element={<AdminDashboard />} />
                    <Route path="games" element={<AdminGames />} />
                    <Route path="support" element={<AdminSupport />} />
                    <Route path="duplicates" element={<AdminDuplicates />} />
                    <Route path="users/:id/games" element={<AdminUserGames />} />
                    <Route element={<SuperAdminRoute />}>
                      <Route path="settings" element={<SuperadminSettings />} />
                    </Route>
                  </Route>
                  <Route path="/hackathons" element={<ForJudges judge={<JudgeHackathons />} other={<Hackathons />} />} />
                    <Route path="/hackathons/:id/teams" element={<HackathonTeams />} />
                  <Route path="/hackathons/:id/rounds/:number/interview" element={<InterviewRound />} />
                  <Route path="/hackathons/:id/rounds/:number/interview/:inviteId" element={<InterviewResult />} />
                  <Route element={<PermissionRoute feature="view_leaderboard" />}>
                    <Route path="/hackathons/:id/leaderboard" element={<Leaderboard />} />
                  </Route>
                  <Route path="/hackathons/:hackathonId/submit/:teamId/:problemStatementId" element={<Submit />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
              </Suspense>
            </ConfirmProvider>
          </AuthProvider>
      </MusicProvider>
    </ErrorBoundary>
  );
}

export default App;
