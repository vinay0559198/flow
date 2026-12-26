import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { one } from './db.js'
import { ensure } from './actions.js'

const renderer = fileURLToPath(new URL('./quotation.py', import.meta.url))
export const documentHash = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function renderQuote(fields) {
  return new Promise((resolve, reject) => {
    const proc = execFile(
      'python3',
      ['-I', renderer],
      {
        encoding: 'buffer',
        timeout: 12000,
        maxBuffer: 2 * 1024 * 1024,
        env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
      },
      (err, output) => {
        if (
          err ||
          !output?.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
          !output.subarray(-24).includes('%%EOF')
        ) {
          const message =
            err?.code === 42
              ? 'The PDF font does not support a character in these details. Review the text before continuing.'
              : 'Could not create the PDF. Check the renderer before preparing this quotation.'
          reject(Object.assign(Error(message), { status: err?.code === 42 ? 422 : 503 }))
        } else resolve(output)
      },
    )
    proc.stdin.on('error', () => {})
    proc.stdin.end(JSON.stringify(fields))
  })
}
export async function saveDocument(c, q, e) {
  // Only the fields visible to the customer cross into the renderer.
  const { origin, destination, cargo, weight, mode, pickup, dimensions, documents } = e.details
  const fields = {
    origin,
    destination,
    cargo,
    weight,
    mode,
    pickup,
    dimensions,
    documents,
    company: e.company || '',
    contact: e.contact,
    recipient: q.recipient,
    reference: e.reference,
    version: q.version,
    issued: new Date(q.created_at).toISOString().slice(0, 10),
    validity: q.valid_until,
    currency: q.currency,
    total: Number(q.selling).toFixed(2),
    terms: q.rates.terms,
    carrier: q.rates.carrier,
    service: q.rates.service,
  }
  const pdf = await renderQuote(fields)
  const name = 'Flow-Quotation-' + e.reference + '-v' + q.version + '.pdf'
  const hash = documentHash(pdf)
  await c.query(
    `INSERT INTO quotation_documents(quote_id,filename,content,digest,body,recipient)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(quote_id) DO NOTHING`,
    [q.id, name, pdf, hash, q.body, q.recipient],
  )
}
export async function documentFor(c, q, approvalRequired = false) {
  const doc = await one(c, 'SELECT * FROM quotation_documents WHERE quote_id=$1', [q.id])
  ensure(
    doc &&
      doc.recipient === q.recipient &&
      doc.body === q.body &&
      documentHash(doc.content) === doc.digest &&
      (!approvalRequired || q.approved_pdf === doc.digest),
    'The quotation PDF is missing or changed. Prepare a new version for review.',
    409,
  )
  return doc
}
// Historical quotes can be downloaded only when their original shipment data still matches.
export async function getDocument(c, id) {
  const q = await one(
    c,
    `SELECT q.*,a.pdf_digest AS approved_pdf FROM quotations q LEFT JOIN quote_approvals a ON q.id=a.quote_id WHERE q.id=$1 FOR UPDATE OF q`,
    [id],
  )
  ensure(q, 'Quote not found.', 404)
  if (!(await one(c, 'SELECT 1 FROM quotation_documents WHERE quote_id=$1', [id]))) {
    const e = await one(c, 'SELECT * FROM enquiries WHERE id=$1 AND revision=$2', [
      q.enquiry_id,
      q.revision,
    ])
    ensure(
      e &&
        q.body.includes(e.reference + ' / v' + q.version) &&
        q.body.includes('Total: ' + q.currency + ' ' + Number(q.selling).toFixed(2)) &&
        Object.entries(e.details).every(([key, value]) =>
          q.body.includes(key[0].toUpperCase() + key.slice(1) + ': ' + value),
        ),
      'The original shipment details have changed. Use the archived text for this version.',
      409,
    )
    await saveDocument(c, q, e)
  }
  return documentFor(c, q, !!q.approved_pdf)
}
