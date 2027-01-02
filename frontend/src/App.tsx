import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';
import PageLayout from './components/PageLayout';
import LoadingScreen from './components/LoadingScreen';
import { AuthProvider, useAuth } from './hooks/useAuth';
import JudgeGate from './components/JudgeGate';
import { ParticipantGate } from './pages/participant/common';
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
import ConsentPage from './pages/ConsentPage';
import RefundPolicyPage from './pages/RefundPolicyPage';
import PaymentTermsPage from './pages/PaymentTermsPage';
import PrivateRoute from './components/PrivateRoute';
import PermissionRoute from './components/PermissionRoute';
import SuperAdminRoute from './components/SuperAdminRoute';

import ZethetaDone from './pages/ZethetaDone';
import TermsGate from './components/TermsGate';
import NotFound from './pages/NotFound';
import RouteHead from './seo/RouteHead';
import PixelPageViews from './components/PixelPageViews';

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
const AdminSignupLinks = lazy(() => import('./pages/AdminSignupLinks'));
const AdminReminders = lazy(() => import('./pages/AdminReminders'));
const JoinLink = lazy(() => import('./pages/JoinLink'));
const JudgeSetup = lazy(() => import('./pages/judge/JudgeSetup'));
const JudgeDashboard = lazy(() => import('./pages/judge/JudgeDashboard'));
const JudgeHackathons = lazy(() => import('./pages/judge/JudgeHackathons'));
const JudgeReports = lazy(() => import('./pages/judge/JudgeReports'));
const JudgeProfile = lazy(() => import('./pages/judge/JudgeProfile'));
const JudgeTeams = lazy(() => import('./pages/judge/JudgeTeams'));
const JudgeTeam = lazy(() => import('./pages/judge/JudgeTeam'));
const JudgeRubric = lazy(() => import('./pages/judge/JudgeRubric'));
const JudgeGuide = lazy(() => import('./pages/judge/JudgeGuide'));
const ParticipantSetup = lazy(() => import('./pages/participant/ParticipantSetup'));
const ParticipantDashboard = lazy(() => import('./pages/participant/ParticipantDashboard'));
const ParticipantHackathons = lazy(() => import('./pages/participant/ParticipantHackathons'));
const ParticipantProfile = lazy(() => import('./pages/participant/ParticipantProfile'));

/**
 * Judges get the judges' panel and participants the participants' portal at the same addresses
 * everyone else uses (judges once their setup is finished; participants once they finish or skip theirs).
 */
function ForJudges({ judge, participant, other }: { judge: React.ReactNode; participant?: React.ReactNode; other: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role === 'judge') return <JudgeGate>{judge}</JudgeGate>;
  if (user?.role === 'participant' && participant) return <ParticipantGate>{participant}</ParticipantGate>;
  return <>{other}</>;
}

/** Pages only judges have (their teams, scoring, rubric, guide); everyone else goes to the dashboard. */
function JudgeOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'judge') return <Navigate to="/dashboard" replace />;
  return <JudgeGate>{children}</JudgeGate>;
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
              <PixelPageViews />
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
                <Route path="/consent" element={<ConsentPage />} />
                <Route path="/refund-policy" element={<RefundPolicyPage />} />
                <Route path="/payment-terms" element={<PaymentTermsPage />} />
                <Route path="/auth/zetheta/done" element={<ZethetaDone />} />
                {/* Tracked sign-up links made in Admin → Sign-up links. */}
                <Route path="/join/:slug" element={<JoinLink />} />
                {/* Public: anyone can play as a guest; signed-in players can also save scores. */}
                <Route path="/play/:slug" element={<PlayGame />} />
                <Route element={<PrivateRoute />}>
                  {/* Email link: log in, then land on the contest's track picker. */}
                  <Route path="/hackathons/:id/choose-track" element={<ChooseTrack />} />
                  <Route path="/dashboard" element={<ForJudges judge={<JudgeDashboard />} participant={<ParticipantDashboard />} other={<Dashboard />} />} />
                  <Route path="/judge/setup" element={<JudgeSetup />} />
                  <Route path="/judge/hackathons/:id" element={<JudgeOnly><JudgeTeams /></JudgeOnly>} />
                  <Route path="/judge/hackathons/:id/teams/:teamId" element={<JudgeOnly><JudgeTeam /></JudgeOnly>} />
                  <Route path="/judge/preview" element={<JudgeOnly><JudgeTeam preview /></JudgeOnly>} />
                  <Route path="/judge/rubric" element={<JudgeOnly><JudgeRubric /></JudgeOnly>} />
                  <Route path="/judge/guide" element={<JudgeOnly><JudgeGuide /></JudgeOnly>} />
                  <Route path="/participant/setup" element={<ParticipantSetup />} />
                  <Route path="/profile" element={<ForJudges judge={<JudgeProfile />} participant={<ParticipantProfile />} other={<ProfilePage />} />} />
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
                    <Route path="signup-links" element={<AdminSignupLinks />} />
                    <Route path="reminders" element={<AdminReminders />} />
                    <Route path="users/:id/games" element={<AdminUserGames />} />
                    <Route element={<SuperAdminRoute />}>
                      <Route path="settings" element={<SuperadminSettings />} />
                    </Route>
                  </Route>
                  <Route path="/hackathons" element={<ForJudges judge={<JudgeHackathons />} participant={<ParticipantHackathons />} other={<Hackathons />} />} />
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

/** /hackathons/<id>/choose-track (behind login) opens the contest page on its track picker. */
function ChooseTrack() {
  const { id } = useParams();
  return <Navigate to={`/hackathons/${id}#tracks`} replace />;
}
