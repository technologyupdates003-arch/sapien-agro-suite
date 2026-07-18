import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/lib/auth";
import { ProtectedRoute } from "@/lib/ProtectedRoute";
import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/sonner";

import AuthPage from "@/pages/Auth";
import Dashboard from "@/pages/Dashboard";
import POS from "@/pages/POS";
import Products from "@/pages/Products";
import Inventory from "@/pages/Inventory";
import Sales from "@/pages/Sales";
import Credits from "@/pages/Credits";
import Customers from "@/pages/Customers";
import Suppliers from "@/pages/Suppliers";
import Purchases from "@/pages/Purchases";
import Stores from "@/pages/Stores";
import Transfers from "@/pages/Transfers";
import SupplierDashboard from "@/pages/SupplierDashboard";
import AuditLogs from "@/pages/AuditLogs";
import OfflineQueue from "@/pages/OfflineQueue";
import Staff from "@/pages/Staff";
import Reports from "@/pages/Reports";
import Settings from "@/pages/Settings";
import Distributor from "@/pages/Distributor";
import Driver from "@/pages/Driver";
import Shifts from "@/pages/Shifts";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/pos" element={<POS />} />
            <Route path="/shifts" element={<Shifts />} />
            <Route path="/products" element={<Products />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/credits" element={<Credits />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/supplier-dashboard" element={<SupplierDashboard />} />
            <Route path="/purchases" element={<Purchases />} />
            <Route path="/stores" element={<Stores />} />
            <Route path="/transfers" element={<Transfers />} />
            <Route path="/audit-logs" element={<AuditLogs />} />
            <Route path="/offline-queue" element={<OfflineQueue />} />
            <Route path="/staff" element={<Staff />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/distributor" element={<Distributor />} />
            <Route path="/driver" element={<Driver />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-right" richColors />
    </AuthProvider>
  );
}
