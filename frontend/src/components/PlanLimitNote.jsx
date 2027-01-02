import { PLANS_URL } from '../hooks/usePlan'
import TranslatedLabel from './TranslatedLabel'

/**
 * Says why the plan refused something, with a link to the price list. It stays on the screen after
 * the upgrade dialog is closed.
 * refusal: what planRefusal(err) returned. className: spacing and text size for the place it sits in.
 */
export default function PlanLimitNote({ refusal, className = '' }) {
  return (
    <p role="status" className={`rounded-xl border border-amber-200 bg-amber-50 text-amber-900 ${className}`}>
      <TranslatedLabel text={refusal.message} />{' '}
      <a href={PLANS_URL} className="whitespace-nowrap font-semibold underline">
        <TranslatedLabel text="See plans" />
      </a>
    </p>
  )
}
