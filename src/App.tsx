import { Navigate, Route, Routes } from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { Spin } from 'antd'
import { useAuth } from './auth'
import AppLayout from './layouts/AppLayout'
const LoginPage = lazy(() => import('./pages/LoginPage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const SearchPage = lazy(() => import('./pages/SearchPage'))
const DocumentsPage = lazy(() => import('./pages/DocumentsPage'))
const DocumentDetailPage = lazy(() => import('./pages/DocumentDetailPage'))
const DocumentEditPage = lazy(() => import('./pages/DocumentEditPage'))
const ChatPage = lazy(() => import('./pages/ChatPage'))
const GraphPage = lazy(() => import('./pages/GraphPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const UsersPage = lazy(() => import('./pages/admin/UsersPage'))
const RolesPage = lazy(() => import('./pages/admin/RolesPage'))
const TeamsPage = lazy(() => import('./pages/admin/TeamsPage'))
const ReviewsPage = lazy(() => import('./pages/admin/ReviewsPage'))
const FavoritesPage = lazy(() => import('./pages/FavoritesPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const SharePage = lazy(() => import('./pages/SharePage'))
const DocumentVersionsPage = lazy(() => import('./pages/DocumentVersionsPage'))
const CategoriesPage = lazy(() => import('./pages/admin/CategoriesPage'))
const BroadcastPage = lazy(() => import('./pages/admin/BroadcastPage'))
import { can, isAdmin, isReviewer } from './utils'

function Guard({ children }: { children: ReactNode }) {
  const user = useAuth()
  if (!user) return <Navigate to="/login" replace />
  return children
}

function Perm({ code, children }: { code: string; children: ReactNode }) {
  const user = useAuth()
  if (!can(user, code)) return <Navigate to="/dashboard" replace />
  return children
}

export default function App() {
  const user = useAuth()
  return (
    <Suspense fallback={<div className="kh-page kh-page-loading"><Spin size="large" /></div>}><Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route path="/share/:code" element={<SharePage />} />
      <Route
        path="/"
        element={
          <Guard>
            <AppLayout />
          </Guard>
        }
      >
        <Route path="documents/mine" element={<Perm code="document:list"><DocumentsPage key="mine" mine /></Perm>} />
        <Route path="favorites" element={<Perm code="document:list"><FavoritesPage /></Perm>} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="documents/:id/versions" element={can(user,'document:list') || can(user,'document:version') ? <DocumentVersionsPage /> : <Navigate to="/dashboard" replace />} />
        <Route path="admin/categories" element={<Perm code="document:category"><CategoriesPage /></Perm>} />
        <Route path="admin/notifications" element={isAdmin(user) ? <BroadcastPage /> : <Navigate to="/dashboard" replace />} />
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route
          path="documents"
          element={
            <Perm code="document:list">
              <DocumentsPage key="all" />
            </Perm>
          }
        />
        <Route
          path="documents/new"
          element={
            <Perm code="document:create">
              <DocumentEditPage />
            </Perm>
          }
        />
        <Route
          path="documents/:id/edit"
          element={
            <Perm code="document:edit">
              <DocumentEditPage />
            </Perm>
          }
        />
        <Route
          path="documents/:id"
          element={
            <Perm code="document:list">
              <DocumentDetailPage />
            </Perm>
          }
        />
        <Route
          path="search"
          element={
            <Perm code="search">
              <SearchPage />
            </Perm>
          }
        />
        <Route
          path="chat"
          element={
            <Perm code="search">
              <ChatPage />
            </Perm>
          }
        />
        <Route
          path="graph"
          element={
            <Perm code="search">
              <GraphPage />
            </Perm>
          }
        />
        <Route
          path="profile"
          element={
            <Perm code="profile">
              <ProfilePage />
            </Perm>
          }
        />
        <Route
          path="admin/users"
          element={isAdmin(user) ? <UsersPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/roles"
          element={isAdmin(user) ? <RolesPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/teams"
          element={isAdmin(user) ? <TeamsPage /> : <Navigate to="/dashboard" replace />}
        />
        <Route
          path="admin/reviews"
          element={isReviewer(user) ? <ReviewsPage /> : <Navigate to="/dashboard" replace />}
        />
      </Route>
      <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
    </Routes></Suspense>
  )
}
