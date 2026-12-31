import { lazy, ReactNode, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import type { Role } from "./api/types";
import { AuthProvider } from "./auth/AuthContext";
import { RequireRole, RoleHome } from "./auth/RequireRole";
import Layout from "./components/Layout";
import { classroom, rehearsal } from "./demoRoles";
import { Lang, LanguageProvider } from "./i18n";
import DonorPage from "./pages/DonorPage";
import FamilyPage from "./pages/FamilyPage";
import LoginPage from "./pages/LoginPage";
import RegisterDonorPage from "./pages/RegisterDonorPage";
import VolunteerPage from "./pages/VolunteerPage";
import AwayPage from "./pages/senior/AwayPage";
import ItemsPage from "./pages/senior/ItemsPage";
import MealPage from "./pages/senior/MealPage";
import SeniorHome from "./pages/senior/SeniorHome";
import AuditPage from "./pages/staff/AuditPage";
import OutboxPage from "./pages/staff/OutboxPage";
import SeniorPage from "./pages/staff/SeniorPage";
import SeniorsPage from "./pages/staff/SeniorsPage";
import StockPage from "./pages/staff/StockPage";
import TasksPage from "./pages/staff/TasksPage";
import TodayPage from "./pages/staff/TodayPage";

// Keep the build-time guard next to import() so Vite also omits the lazy JS and CSS chunks.
const RehearsalPage = import.meta.env.DEV && rehearsal ? lazy(() => import("./pages/RehearsalPage")) : null;

function only(roles: Role[], page: ReactNode) {
  return <RequireRole roles={roles}>{page}</RequireRole>;
}

/** `lang` starts the app in that language (tests); left out, the stored choice or the browser decides. */
export default function App({ lang }: { lang?: Lang } = {}) {
  return (
    <LanguageProvider initial={lang}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            {RehearsalPage && <Route path="/demo" element={<Suspense fallback={null}><RehearsalPage /></Suspense>} />}
            <Route element={<Layout />}>
              <Route path="/login" element={<LoginPage />} />
              {!classroom && <Route path="/register" element={<RegisterDonorPage />} />}
              <Route path="/" element={<RoleHome />} />

              <Route path="/senior" element={only(["senior"], <SeniorHome />)} />
              <Route path="/senior/meal" element={only(["senior"], <MealPage />)} />
              <Route path="/senior/items" element={only(["senior"], <ItemsPage />)} />
              <Route path="/senior/away" element={only(["senior"], <AwayPage />)} />
              <Route path="/family" element={only(["family"], <FamilyPage />)} />
              <Route path="/volunteer" element={only(["volunteer"], <VolunteerPage />)} />
              <Route path="/donor" element={only(["donor"], <DonorPage />)} />

              <Route path="/staff" element={only(["staff"], <TodayPage />)} />
              <Route path="/staff/seniors" element={only(["staff"], <SeniorsPage />)} />
              <Route path="/staff/seniors/:id" element={only(["staff"], <SeniorPage />)} />
              <Route path="/staff/tasks" element={only(["staff"], <TasksPage />)} />
              <Route path="/staff/stock" element={only(["staff"], <StockPage />)} />
              <Route path="/staff/outbox" element={only(["staff"], <OutboxPage />)} />
              <Route path="/staff/audit" element={only(["staff"], <AuditPage />)} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </LanguageProvider>
  );
}
