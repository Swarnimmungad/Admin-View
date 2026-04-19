import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import LoginPage from '../app/admin/login/page'
import RegisterPage from '../app/admin/register/page'
import DashboardPage from '../app/admin/app/dashboard/page'
import WarRoomPage from '../app/admin/app/war-room/page'
import DepartmentsPage from '../app/admin/app/departments/page'
import DepartmentDetailPage from '../app/admin/app/departments/[id]/page'
import CasesPage from '../app/admin/app/cases/page'
import CaseDetailPage from '../app/admin/app/cases/[id]/page'
import AuditPage from '../app/admin/app/audit/page'
import SettingsPage from '../app/admin/app/settings/page'
import EmployeeDetailPage from '../app/admin/app/employees/[employeeId]/page'
import AdminProfilePage from '../app/admin/app/profile/page'
import AIAssistantPage from '../app/admin/app/ai-assistant/page'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/admin/login" replace />} />
        <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/admin/register" element={<RegisterPage />} />
        <Route path="/war-room" element={<WarRoomPage />} />
        <Route path="/admin/app/overview" element={<DashboardPage />} />
        <Route path="/admin/app/dashboard" element={<WarRoomPage />} />
        <Route path="/admin/app/war-room" element={<WarRoomPage />} />
        <Route path="/admin/app/departments" element={<DepartmentsPage />} />
        <Route path="/admin/app/departments/:id" element={<DepartmentDetailPage />} />
        <Route path="/admin/app/cases" element={<CasesPage />} />
        <Route path="/admin/app/cases/:id" element={<CaseDetailPage />} />
        <Route path="/admin/app/audit" element={<AuditPage />} />
        <Route path="/admin/app/settings" element={<SettingsPage />} />
        <Route path="/admin/app/profile" element={<AdminProfilePage />} />
        <Route path="/admin/app/ai-assistant" element={<AIAssistantPage />} />
        <Route path="/admin/app/employees/:employeeId" element={<EmployeeDetailPage />} />
        <Route path="*" element={<Navigate to="/admin/login" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
