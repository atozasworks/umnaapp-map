import { useEffect, useMemo } from 'react'
import api from '../services/api'
import { useAuth } from './AuthContext'
import { useAtozasPlan, watchUpgrades } from '../lib/atozasPlansReact'
import { ATOZAS_APP_ID, PLANS_URL, PLAN_ACCENT, PlanContext } from '../hooks/usePlan'

const fetchMe = (fresh) =>
  api.get('/billing/me', { params: fresh ? { fresh: 1 } : undefined }).then((res) => res.data)

/**
 * ATOZAS plans for the whole app: reads the plan of the signed-in person once and starts the
 * upgrade dialog (every HTTP 402 { code: 'ATOZAS_PLAN' } answer of the API opens it).
 * Read the plan with usePlan() from hooks/usePlan.
 */
export function PlanProvider({ children }) {
  const { user } = useAuth()
  const plan = useAtozasPlan(fetchMe, [user?.id])

  useEffect(() => {
    watchUpgrades({ app: ATOZAS_APP_ID, plansUrl: PLANS_URL, accent: PLAN_ACCENT })
  }, [])

  // useAtozasPlan builds a new object on every render: hand the same one down until the plan changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => plan, [plan.me, plan.loading])

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>
}
