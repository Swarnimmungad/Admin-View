'use client'

import React from 'react'
import { employeeApi, EmployeeApiError } from '@/lib/api'

export type EmployeeGateState =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated_no_consent'
  | 'consented_ready'

export function useEmployeeGate() {
  const [state, setState] = React.useState<EmployeeGateState>('loading')
  const [policyVersion, setPolicyVersion] = React.useState<string | undefined>(undefined)
  const checkedRef = React.useRef(false)

  const refresh = React.useCallback(async () => {
    try {
      await employeeApi.verify()
      const consent = await employeeApi.consentStatus()
      setPolicyVersion(consent?.policyVersion)
      if (consent?.consentRequired && !consent?.consentEnabled) {
        setState('authenticated_no_consent')
      } else {
        setState('consented_ready')
      }
    } catch (error) {
      if (error instanceof EmployeeApiError) {
        if (error.status === 401) {
          setState('unauthenticated')
          return
        }
        if (error.status === 403 && (error.code === 'CONSENT_REQUIRED' || error.code === 'CONSENT_REVOKED')) {
          setState('authenticated_no_consent')
          return
        }
      }
      setState('unauthenticated')
    }
  }, [])

  React.useEffect(() => {
    if (checkedRef.current) return
    checkedRef.current = true
    refresh()
  }, [refresh])

  return { state, policyVersion, refresh }
}
