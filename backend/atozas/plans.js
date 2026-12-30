/**
 * ATOZAS plans for UMNAAPP: which plan a person has and what it unlocks.
 * The kit (atozasPlans.cjs) and the feature list (atozas-features.json) sit next to this file;
 * the same list lives on atozasindia.in as billing/config/features/umnaapp.json.
 *
 * Money is taken only on atozasindia.in. Nothing here refuses a request while
 * ATOZAS_CLIENT_ID / ATOZAS_CLIENT_SECRET are missing, ATOZAS cannot be reached,
 * or ATOZAS_BILLING_ENFORCE=off: the app then works as it did before.
 */
import '../loadEnv.js'
import { validationResult } from 'express-validator'
import atozasPlans from './atozasPlans.cjs'

const { createAtozasPlans } = atozasPlans

// UMNAAPP users have no ATOZAS id column: the e-mail is what ATOZAS knows them by.
const getUser = (req) => (req && req.user ? { email: req.user.email, id: req.user.id } : null)

export const plans = createAtozasPlans({
  appId: process.env.ATOZAS_APP_ID || 'umnaapp',
  returnUrl: process.env.APP_PUBLIC_URL || process.env.FRONTEND_URL || '',
  getUser,
})

/** True when express-validator found nothing wrong: a use is counted only for a request that will run. */
export const requestIsValid = (req) => validationResult(req).isEmpty()

/** Give a counted use back after the work failed or no AI was used. Once per request; never throws. */
export function refundFeature(req) {
  try {
    if (req && typeof req.atozasRefund === 'function' && !req.atozasRefunded) {
      req.atozasRefunded = true
      Promise.resolve(req.atozasRefund()).catch(() => {})
    }
  } catch (err) {
    console.error('[atozas-plans] refund:', err?.message || err)
  }
}

/**
 * A check inside a handler, after the app's own checks. Answers null when the person may go on,
 * else the body to send with HTTP 402. opts: { use, count } as in plans.use; count may be a
 * function (it is called here so its failure cannot break the route).
 */
export async function featureRefusal(req, key, opts = {}) {
  try {
    const count = typeof opts.count === 'function' ? await opts.count() : opts.count
    const state = await plans.use(getUser(req), key, { use: opts.use, count })
    return state.allowed ? null : plans.refusal(state)
  } catch (err) {
    console.error(`[atozas-plans] ${key}:`, err?.message || err)
    return null
  }
}

/**
 * Extra stops on one route (feature "route_stops"). GET /api/map/route is called several times
 * for one trip, so the cached plan decides first; ATOZAS is asked only when that says the route
 * has more stops than the plan allows. A route without extra stops is never checked.
 */
export async function routeStopsGate(req, res, next) {
  try {
    const stops = String(req.query?.waypoints || '').split(';').filter(Boolean).length
    if (stops < 1) return next()
    const user = getUser(req)
    const plan = await plans.entitlement(user)
    const feature = plan && plan.enforce && plan.features ? plan.features.route_stops : null
    const fits =
      !feature ||
      (feature.enabled !== false &&
        (feature.limit === null || feature.limit === undefined || stops <= Number(feature.limit)))
    if (fits) return next()
    const state = await plans.use(user, 'route_stops', { count: stops - 1 })
    if (state.allowed) return next()
    return res.status(402).json(plans.refusal(state))
  } catch (err) {
    console.error('[atozas-plans] route_stops:', err?.message || err)
    return next()
  }
}

export default plans
