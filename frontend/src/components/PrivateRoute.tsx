import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import PageLayout from './PageLayout';
import LoadingScreen from './LoadingScreen';

export default function PrivateRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <PageLayout className="flex items-center justify-center">
        <LoadingScreen message="Loading arena..." />
      </PageLayout>
    );
  }

  // Come back to the page the visitor asked for (e.g. /play/<game>) after logging in.
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  // An admin-set temporary password must be replaced before anything else.
  // Judges choose theirs on the first step of the judges' panel setup.
  if (user.must_change_password && user.role === 'judge' && location.pathname !== '/judge/setup') {
    return <Navigate to="/judge/setup" replace />;
  }
  if (user.must_change_password && user.role !== 'judge' && location.pathname !== '/change-password') {
    return <Navigate to={`/change-password?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <Outlet />;
}
