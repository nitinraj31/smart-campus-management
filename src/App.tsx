import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { AppShell } from './components/AppShell.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { RoleDashboards } from './pages/dashboards/RoleDashboards.tsx';
import { TimetableWorkspacePage } from './pages/TimetableWorkspacePage.tsx';
import { MultiViewExplorerPage } from './pages/MultiViewExplorerPage.tsx';
import { ApprovalWorkspacePage } from './pages/ApprovalWorkspacePage.tsx';
import { ResourcesPage } from './pages/ResourcesPage.tsx';
import { FacultyPortalPage, StudentPortalPage } from './pages/PortalsPage.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { AuditAndSettingsPage } from './pages/AuditAndSettingsPage.tsx';
import { ConflictMatrixPage } from './pages/ConflictMatrixPage.tsx';
import { SubstitutionsPage } from './pages/SubstitutionsPage.tsx';
import { RoomDoorPublicPage } from './pages/RoomDoorPublicPage.tsx';
import { RoomFinderPage } from './pages/RoomFinderPage.tsx';
import { ImportAndRolloverPage } from './pages/ImportAndRolloverPage.tsx';

function AuthenticatedRoutes() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center">
        <div className="text-sm font-medium text-[#142B4A]">
          Loading SmartTime AI Workspace...
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginPage />;
  }

  const role = session.user.roleCode;
  const defaultHome =
    role === 'STUDENT' ? '/portal/student' : role === 'FACULTY' ? '/portal/faculty' : '/';

  return (
    <AppShell>
      <Routes>
        <Route
          path="/"
          element={
            role === 'STUDENT' || role === 'FACULTY' ? (
              <Navigate to={defaultHome} replace />
            ) : (
              <RoleDashboards />
            )
          }
        />
        <Route path="/workspace" element={<TimetableWorkspacePage />} />
        <Route path="/approvals" element={<ApprovalWorkspacePage />} />
        <Route path="/explorer" element={<MultiViewExplorerPage />} />
        <Route path="/conflicts" element={<ConflictMatrixPage />} />
        <Route path="/substitutions" element={<SubstitutionsPage />} />
        <Route path="/room-finder" element={<RoomFinderPage />} />
        <Route path="/resources" element={<ResourcesPage />} />
        <Route path="/rollover" element={<ImportAndRolloverPage />} />
        <Route path="/portal/faculty" element={<FacultyPortalPage />} />
        <Route path="/portal/student" element={<StudentPortalPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/audit" element={<AuditAndSettingsPage />} />
        <Route path="*" element={<Navigate to={defaultHome} replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/door/:kind/:id" element={<RoomDoorPublicPage />} />
          <Route path="*" element={<AuthenticatedRoutes />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
