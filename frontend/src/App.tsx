import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import HomePage from '../app/page'
import FeaturesPage from '../app/features/page'
import EmployeeLoginPage from '../app/employee/login/page'
import EmployeeRegisterPage from '../app/employee/register/page'
import EmployeeDashboardPage from '../app/employee/dashboard/page'
import ConsentRequiredPage from '../app/employee/consent-required/page'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/features" element={<FeaturesPage />} />
        <Route path="/employee/login" element={<EmployeeLoginPage />} />
        <Route path="/employee/register" element={<EmployeeRegisterPage />} />
        <Route path="/employee/dashboard" element={<EmployeeDashboardPage />} />
        <Route path="/employee/consent-required" element={<ConsentRequiredPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
