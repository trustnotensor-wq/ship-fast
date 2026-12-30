import { createContext, useContext } from 'react'

export interface DashboardState {
  deviceMode: 'desktop' | 'tablet' | 'mobile'
  isSidebarCollapsed: boolean
  isPreviewLoading: boolean
  hasUnsavedChanges: boolean
}

export interface DashboardActions {
  setDeviceMode: (mode: 'desktop' | 'tablet' | 'mobile') => void
  toggleSidebar: () => void
  setPreviewLoading: (loading: boolean) => void
  setUnsavedChanges: (hasChanges: boolean) => void
}

const DashboardContext = createContext<{
  state: DashboardState
  actions: DashboardActions
} | null>(null)

export function useDashboard() {
  const context = useContext(DashboardContext)
  if (!context) {
    throw new Error('useDashboard must be used within DashboardProvider')
  }
  return context
}

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const state: DashboardState = {
    deviceMode: 'desktop',
    isSidebarCollapsed: false,
    isPreviewLoading: false,
    hasUnsavedChanges: false,
  }

  const actions: DashboardActions = {
    setDeviceMode: () => {},
    toggleSidebar: () => {},
    setPreviewLoading: () => {},
    setUnsavedChanges: () => {},
  }

  return (
    <DashboardContext.Provider value={{ state, actions }}>
      {children}
    </DashboardContext.Provider>
  )
}
