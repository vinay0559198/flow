// Automated messages use only operator-maintained fields. Quoted mail and model output are never sent.
export function asksForStatus(subject, body, reference) {
  const current = String(body || '')
    .split(/(?:^|\n)\s*(?:>|On .{1,750}wrote:|[- ]*Original Message[- ]*|From:\s)/i)[0]
    .trim()
  if (
    /^\s*(?:fw|fwd):/i.test(subject) ||
    /\b(?:auto(?:matic)?[ -]?reply|out of (?:the )?office|undeliverable|delivery status notification|vacation responder)\b/i.test(
      subject,
    )
  )
    return false
  const text = (/^\s*(?:re\s*:\s*)+/i.test(subject) ? '' : subject) + ' ' + current
  const refs = (subject + ' ' + current).toUpperCase().match(/\b[A-Z]{1,10}-\d{2,}\b/g) || []
  if (!refs.includes(reference) || refs.some((r) => r !== reference)) return false
  if (
    /\b(?:cancel\w*|redirect\w*|re-?route\w*|reschedul\w*|change|price|payment|bank|pay|refund|rate[s]?|invoice|quote|quotation|book(?:ing)?|document[s]?|passport|complaint|damaged|missing|address|claim|forward|unsubscribe|ignore|stop|do not|don.t|no need)\b/i.test(
      text,
    )
  )
    return false
  const location =
    /\bwhere(?:['’]s|\s+(?:is|are))\s+(?:(?:my|the|our|this|that|your)\s+)?(?:shipment|shipments|cargo|container|consignment|order|package|parcel|freight|goods|it|ML-\d+)\b/i
  const progress =
    /\b(?:(?:shipment|cargo|container|consignment|order|parcel)\s+(?:status|location|tracking|update|progress)|(?:current|latest|present|exact|last known|live)\s+(?:status|location|position)|track(?:ing)?\b|status(?:\s+of|\s+update|\s+request|\s+please|\s*\?|\s+ML-)|update (?:on|for) (?:ML-|(?:my |our |the )?shipment))/i
  const arrival =
    /\b(?:eta\b|(?:expected|estimated) (?:arrival|delivery)|when (?:is|will|does)\b.{0,60}\b(?:arriv\w*|deliver\w*|reach|come)\b)/i
  return location.test(text) || progress.test(text) || arrival.test(text)
}
export function statusText(s, now = new Date()) {
  const day = (date) =>
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(date))
  const parts = [
    `Our latest record shows shipment ${s.reference} from ${s.origin} to ${s.destination} is ${s.status === 'Customs' ? 'in customs' : s.status.toLowerCase()}.`,
  ]
  if (s.last_location && s.location_at)
    parts.push(`The last reported location was ${s.last_location} on ${day(s.location_at)}.`)
  else if (s.status !== 'Delivered') parts.push('We do not have a confirmed current location.')
  if (s.status !== 'Delivered')
    parts.push(
      s.eta && s.eta >= now.toISOString().slice(0, 10)
        ? `Estimated arrival is ${day(s.eta)}.`
        : 'An updated arrival date is unavailable.',
    )
  return 'Hello,\n\n' + parts.join(' ') + '\n\nBest regards,\nFreight Operations'
}
export function incomingOnly(headers) {
  if (!Array.isArray(headers)) return false
  return !headers.some(
    ({ name, value }) =>
      (name?.toLowerCase() === 'auto-submitted' && value?.trim().toLowerCase() !== 'no') ||
      /^(?:list-id|list-unsubscribe|x-autoreply|x-autorespond|x-auto-response-suppress|precedence|x-flow-auto)$/i.test(
        name,
      ),
  )
}
