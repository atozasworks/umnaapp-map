import { createContext, useContext } from 'react'
import { showUpgrade } from '../lib/atozasPlansReact'

/** billing app_id of UMNAAPP on atozasindia.in */
export const ATOZAS_APP_ID = 'umnaapp'
/** The page with the price list; the upgrade dialog sends people here. */
export const PLANS_URL = '/plans'
/** UMNAAPP primary colour (tailwind primary-600) for the plan buttons. */
export const PLAN_ACCENT = '#0284c7'

export const PlanContext = createContext(null)

/** What a screen gets outside PlanProvider: Free, nothing locked. */
const NO_PLAN = Object.freeze({
  loading: false,
  me: null,
  refresh: () => Promise.resolve(null),
  signedIn: false,
  known: true,
  tier: 'free',
  tierLabel: 'Free',
  planCode: null,
  planName: null,
  paid: false,
  enforce: false,
  features: {},
  has: () => true,
  locked: () => false,
  left: () => null,
  limit: () => null,
  minTierLabel: () => null,
  upgradeUrl: null,
  pricingUrl: null,
  accountUrl: null,
})

/**
 * The signed-in person's ATOZAS plan, read once by PlanProvider from GET /api/billing/me:
 * plan.tierLabel, plan.locked('key'), plan.left('key'), plan.limit('key'), plan.refresh().
 * plan.known is false when ATOZAS could not be asked: the tier is then only a guess.
 * The browser only shows locks; the server decides.
 */
export function usePlan() {
  return useContext(PlanContext) || NO_PLAN
}

/** Open the upgrade dialog for a limit the screen itself notices (the server still decides). */
export function showPlanLimit(plan, feature, message) {
  return showUpgrade(
    {
      code: 'ATOZAS_PLAN',
      error: plan.locked(feature) ? 'upgrade_required' : 'limit_reached',
      feature,
      message,
      tier_label: plan.tierLabel,
      min_tier_label: plan.minTierLabel(feature),
    },
    { app: ATOZAS_APP_ID, plansUrl: PLANS_URL, accent: PLAN_ACCENT }
  )
}
