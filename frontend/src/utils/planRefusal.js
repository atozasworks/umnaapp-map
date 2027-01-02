/**
 * The server's answer when the person's plan does not cover a request (HTTP 402), else null.
 * Show its `message`: that is written for people, its `error` ('limit_reached') is not.
 */
export function planRefusal(err) {
  const data = err?.response?.data
  return data?.code === 'ATOZAS_PLAN' ? data : null
}
