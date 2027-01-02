import { useNavigate } from 'react-router-dom'
import AppLogo from '../components/AppLogo'
import { useAuth } from '../contexts/AuthContext'
import { AtozasPlansList } from '../lib/atozasPlansReact'
import { ATOZAS_APP_ID, PLAN_ACCENT, usePlan } from '../hooks/usePlan'

/**
 * Plans (routes /plans and /pricing): the ATOZAS price list of UMNAAPP, the same list
 * atozasindia.in shows for this app. A plan button goes to the checkout on atozasindia.in and
 * comes back to this page. No payment is taken inside UMNAAPP.
 */
export default function PricingPage() {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const plan = usePlan()
  const signedIn = isAuthenticated && plan.signedIn
  // The plan could not be read: the list says so, and asks a person who has paid not to pay again.
  const unknown = isAuthenticated && !plan.loading && !plan.known

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-[#0b1220] text-white">
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden>
        <div className="absolute inset-0 bg-[#0b1220]" />
        <div className="absolute left-1/2 top-[-18%] h-[55%] w-[130%] -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(14,165,233,0.32),transparent_62%)]" />
        <div className="absolute right-[-8%] top-[8%] h-[420px] w-[420px] rounded-full bg-cyan-500/20 blur-[100px] animate-pulse-glow" />
        <div className="absolute bottom-[8%] left-[-12%] h-[360px] w-[360px] rounded-full bg-primary-600/25 blur-[90px] animate-float" />
        <div className="absolute right-[18%] top-[42%] h-[240px] w-[240px] rounded-full bg-violet-600/15 blur-[80px] animate-float-delayed" />
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
          }}
        />
      </div>

      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b1220]/70 pt-[env(safe-area-inset-top)] backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:h-[4.25rem] sm:px-6">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => navigate(isAuthenticated ? '/' : '/welcome')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label={isAuthenticated ? 'Back to map' : 'Back to home'}
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <AppLogo decorative imgClassName="h-8 w-auto max-h-9 object-contain drop-shadow-lg" />
            <span className="truncate bg-gradient-to-r from-sky-300 via-cyan-200 to-primary-300 bg-clip-text text-lg font-bold tracking-tight text-transparent sm:text-xl">
              UMNAAPP
            </span>
          </div>
          <span className="inline-flex shrink-0 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300">
            {signedIn && !unknown ? `Your plan: ${plan.tierLabel}` : 'Plans'}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-[max(3rem,env(safe-area-inset-bottom))] pt-10 sm:px-6 sm:pt-14 lg:pt-16">
        <section className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-4 py-2 text-xs font-medium text-sky-200 backdrop-blur-sm sm:text-sm">
            <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-400" />
            Map, search and directions stay free
          </div>

          <h1 className="mt-6 text-balance text-[2rem] font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
            <span className="text-white">Pick a plan that grows</span>
            <br />
            <span
              className="animate-shimmer bg-gradient-to-r from-sky-300 via-cyan-200 to-emerald-300 bg-clip-text text-transparent"
              style={{ backgroundSize: '200% auto' }}
            >
              with how you use the map
            </span>
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-400 sm:text-lg">
            Paid plans add more saved places, more stops on a route, more offline areas, longer live
            location sharing and more AI answers.
          </p>
        </section>

        <section className="mt-10 rounded-3xl border border-white/10 bg-[#101827]/90 p-4 backdrop-blur-xl sm:mt-12 sm:p-6 lg:p-8">
          <AtozasPlansList
            app={ATOZAS_APP_ID}
            tier={signedIn ? plan.tier : undefined}
            planCode={signedIn ? plan.planCode : undefined}
            planState={unknown ? 'unknown' : undefined}
            theme="dark"
            accent={PLAN_ACCENT}
            heading=""
            compare="open"
          />
        </section>

        <p className="mx-auto mt-8 max-w-xl text-center text-xs leading-relaxed text-slate-500 sm:mt-10 sm:text-sm">
          You pay on atozasindia.in with your ATOZAS account and come straight back here. No payment
          is taken inside UMNAAPP.
        </p>
      </main>
    </div>
  )
}
