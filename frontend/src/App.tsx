import { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import type { Role } from "./api/types";
import { AuthProvider } from "./auth/AuthContext";
import { RequireRole, RoleHome } from "./auth/RequireRole";
import Layout from "./components/Layout";
import DonorPage from "./pages/DonorPage";
import FamilyPage from "./pages/FamilyPage";
import LoginPage from "./pages/LoginPage";
import PlaceholderPage from "./pages/PlaceholderPage";
import RegisterDonorPage from "./pages/RegisterDonorPage";
import VolunteerPage from "./pages/VolunteerPage";
import ItemsPage from "./pages/senior/ItemsPage";
import MealPage from "./pages/senior/MealPage";
import SeniorHome from "./pages/senior/SeniorHome";
import TasksPage from "./pages/staff/TasksPage";
import TodayPage from "./pages/staff/TodayPage";

// Staff pages still to build (Task 13b: seniors, stock, outbox, activity) are placeholders for now.
function only(roles: Role[], page: ReactNode) {
  return <RequireRole roles={roles}>{page}</RequireRole>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterDonorPage />} />
            <Route path="/" element={<RoleHome />} />

            <Route path="/senior" element={only(["senior"], <SeniorHome />)} />
            <Route path="/senior/meal" element={only(["senior"], <MealPage />)} />
            <Route path="/senior/items" element={only(["senior"], <ItemsPage />)} />
            <Route path="/family" element={only(["family"], <FamilyPage />)} />
            <Route path="/volunteer" element={only(["volunteer"], <VolunteerPage />)} />
            <Route path="/donor" element={only(["donor"], <DonorPage />)} />

            <Route path="/staff" element={only(["staff"], <TodayPage />)} />
            <Route path="/staff/seniors" element={only(["staff"], <PlaceholderPage title="Seniors" />)} />
            <Route path="/staff/seniors/:id" element={only(["staff"], <PlaceholderPage title="Senior profile" />)} />
            <Route path="/staff/tasks" element={only(["staff"], <TasksPage />)} />
            <Route path="/staff/stock" element={only(["staff"], <PlaceholderPage title="Stock" />)} />
            <Route path="/staff/outbox" element={only(["staff"], <PlaceholderPage title="Outbox" />)} />
            <Route path="/staff/audit" element={only(["staff"], <PlaceholderPage title="Activity" />)} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
