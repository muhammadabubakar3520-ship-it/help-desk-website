import { readUsers, readTickets, readSessions } from '../lib/db.js'
import { requireAdmin } from './auth.js'
import { buildPdf, heading, textLine, table } from '../lib/pdf.js'

// The rest of the app renders dates client-side with `toLocaleString()`,
// which uses the visitor's browser timezone. This export happens on the
// server, so `toISOString()` (always UTC) would silently render times
// that are hours off from what the same record shows in the UI. Format
// explicitly in the organization's local timezone instead, so the PDF
// always matches what users see on screen.
const REPORT_TIMEZONE = 'Asia/Karachi'

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: REPORT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})

function formatDate(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const parts = Object.fromEntries(dateFormatter.formatToParts(d).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} PKT`
}

// Sessions hold live login tokens - never put the full token in an
// exported document. Show just enough to tell entries apart.
function maskToken(token) {
  if (!token) return '-'
  return `${token.slice(0, 8)}...`
}

export const exportRoutes = {
  // GET /api/admin/export.pdf - admin-only. Builds a single PDF report
  // covering the user directory, every ticket, and active sessions,
  // straight from the on-disk data store.
  async pdf(req) {
    requireAdmin(req)

    const users = readUsers()
    const tickets = readTickets()
    const sessions = readSessions() // { [token]: { userId, createdAt } }

    const usersById = new Map(users.map((u) => [u.id, u]))
    const sessionRows = Object.entries(sessions).map(([token, session]) => {
      const user = usersById.get(session.userId)
      return [maskToken(token), user ? user.name : `User #${session.userId}`, formatDate(session.createdAt)]
    })

    const lines = []
    lines.push(heading('Help Desk Portal - Admin Data Export', 16))
    lines.push(textLine(`Generated ${formatDate(new Date().toISOString())}`, 9))

    lines.push(heading(`Users (${users.length})`, 12))
    lines.push(
      ...table(
        ['ID', 'Name', 'Email', 'Role', 'Department'],
        users.map((u) => [u.id, u.name, u.email, u.role, u.department]),
        [5, 20, 28, 12, 14]
      )
    )

    lines.push(heading(`Tickets (${tickets.length})`, 12))
    lines.push(
      ...table(
        ['ID', 'Title', 'Requester', 'Priority', 'Status', 'Created'],
        tickets.map((t) => [t.id, t.title, t.requester, t.priority, t.status, formatDate(t.createdAt)]),
        [5, 20, 14, 10, 12, 24]
      )
    )

    lines.push(heading(`Active sessions (${sessionRows.length})`, 12))
    lines.push(
      ...table(['Token', 'User', 'Created'], sessionRows, [12, 22, 24])
    )

    const pdfBuffer = buildPdf(lines)
    const filename = `helpdesk-report-${new Date().toISOString().slice(0, 10)}.pdf`

    return {
      statusCode: 200,
      raw: true,
      contentType: 'application/pdf',
      filename,
      body: pdfBuffer
    }
  }
}
