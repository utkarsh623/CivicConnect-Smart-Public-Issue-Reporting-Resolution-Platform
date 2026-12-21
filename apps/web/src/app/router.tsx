import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { HomePage } from './pages/HomePage';
import {
  AboutPage,
  ExplorePlaceholderPage,
  NotFoundPage,
  ReportPlaceholderPage,
} from './pages/PlaceholderPages';

export function AppRoutes() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/explore" element={<ExplorePlaceholderPage />} />
        <Route path="/report" element={<ReportPlaceholderPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AppShell>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
