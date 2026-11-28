import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import PwaInstallBanner from "./components/PwaInstallBanner";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import PublicShop from "./pages/PublicShop";
import TvDisplay from "./pages/TvDisplay";
import BarberDashboard from "./pages/BarberDashboard";
import OwnerDashboard from "./pages/OwnerDashboard";
import SuperAdminDashboard from "./pages/SuperAdminDashboard";

function ProtectedRoute({ allowedRoles, children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    if (user.role === "super_admin") return <Navigate to="/saas" replace />;
    if (user.role === "owner") return <Navigate to="/owner" replace />;
    return <Navigate to="/barber" replace />;
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <PwaInstallBanner />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/b/:slug" element={<PublicShop />} />
          <Route path="/tv/:slug" element={<TvDisplay />} />
          <Route
            path="/barber"
            element={
              <ProtectedRoute allowedRoles={["barber", "owner"]}>
                <BarberDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/owner"
            element={
              <ProtectedRoute allowedRoles={["owner"]}>
                <OwnerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/saas"
            element={
              <ProtectedRoute allowedRoles={["super_admin"]}>
                <SuperAdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
