import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import Placeholder from './pages/Placeholder.jsx';
import NotFound from './pages/NotFound.jsx';
import Login from './pages/Login.jsx';
import Users from './pages/Users.jsx';
import UserCreate from './pages/UserCreate.jsx';
import DataManagement from './pages/DataManagement.jsx';
import DataUpload from './pages/DataUpload.jsx';
import Loans from './pages/Loans.jsx';
import PolicySetup from './pages/PolicySetup.jsx';
import CaseList from './pages/CaseList.jsx';
import CreateCase from './pages/CreateCase.jsx';
import CaseDetail from './pages/CaseDetail.jsx';
import ApprovalPanel from './pages/ApprovalPanel.jsx';
import LedgerList from './pages/LedgerList.jsx';
import LedgerDetail from './pages/LedgerDetail.jsx';
import { RequireAuth, RequireRole } from './auth/guards.jsx';
import { useAuth } from './auth/AuthContext.jsx';
import { NAV_ITEMS, homeFor } from './routes.js';

function Home() {
  const { user } = useAuth();
  return <Navigate to={homeFor(user.role)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<Home />} />
          {NAV_ITEMS.map((item) => (
            <Route key={item.key} element={<RequireRole roles={item.roles} />}>
              {item.key === '/users' && (
                <>
                  <Route path="/users" element={<Users />} />
                  <Route path="/users/new" element={<UserCreate />} />
                </>
              )}
              {item.key === '/data' && (
                <>
                  <Route path="/data" element={<DataManagement />} />
                  <Route path="/data/:type/upload" element={<DataUpload />} />
                </>
              )}
              {item.key === '/loans' && <Route path="/loans" element={<Loans />} />}
              {item.key === '/policy' && <Route path="/policy" element={<PolicySetup />} />}
              {item.key === '/cases' && (
                <>
                  <Route path="/cases" element={<CaseList />} />
                  <Route path="/cases/new" element={<CreateCase />} />
                  <Route path="/cases/:id" element={<CaseDetail />} />
                </>
              )}
              {item.key === '/approvals' && <Route path="/approvals" element={<ApprovalPanel />} />}
              {item.key === '/ledger' && (
                <>
                  <Route path="/ledger" element={<LedgerList />} />
                  <Route path="/ledger/:id" element={<LedgerDetail />} />
                </>
              )}
              {!item.real && (
                <Route path={`${item.key}/*`} element={<Placeholder title={item.title} />} />
              )}
            </Route>
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
