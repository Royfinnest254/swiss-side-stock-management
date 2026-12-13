# Reports, PDF generation, and email delivery

This page follows the report and email paths visible in source. It does not claim that SMTP delivery to a recipient's inbox is guaranteed.

## PDF activity statement lifecycle

1. A signed-in user selects a period and, optionally, a department in `frontend/src/pages/Reports.jsx`.
2. The browser requests `GET /api/reports/statement-download` with period/date and department query values.
3. `backend/src/routes/reports.js` resolves and validates the range, reads activity rows, and filters by the selected department.
4. The route passes rows and report metadata to `generateActivityPDFBuffer()` in `backend/src/services/reportPdf.js`.
5. PDFKit creates an A4 document in memory, writes branding, summary counts and a paginated activity table, and collects stream chunks into a Node.js `Buffer`.
6. The route sets `Content-Type: application/pdf` and a download filename, then sends the buffer.
7. If the route throws, it logs the server error and returns a JSON 500 response. The browser must handle this separately from a successful PDF response.

```mermaid
sequenceDiagram
    actor User
    participant UI as Reports.jsx
    participant API as reports.js
    participant DB as MySQL pool
    participant PDF as reportPdf.js / PDFKit
    User->>UI: Choose period and department
    UI->>API: GET /statement-download
    API->>DB: Fetch activity rows
    DB-->>API: Movement records
    API->>PDF: Render rows and metadata
    PDF-->>API: PDF Buffer
    API-->>UI: application/pdf attachment
```

The renderer currently sanitizes row labels to printable ASCII, formats dates, counts withdrawal/restock actions, draws repeated table headers after page breaks, and writes page numbers. Check `reportPdf.js` directly before changing the layout; PDF rendering behavior is not equivalent to browser HTML/CSS.

Other PDF routes include reorder draft and shopping-list downloads in `reports.js`. Their layouts and data queries are separate and need their own detailed module notes.

## Report email lifecycle

The frontend calls `POST /api/reports/email` with a recipient and report format/period. The API route assembles metrics and operational data from database queries. In summary mode it sends HTML/text. In detailed mode it builds an activity PDF and attaches it to an email. `backend/src/services/email.js` constructs an SMTP transport from `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASS` and submits the message using Nodemailer.

There are two distinct outcomes:

1. **Generated:** report content and any PDF buffer were created.
2. **Submitted:** the configured SMTP server accepted or rejected the send request.

The code does not establish final inbox delivery, spam-folder placement, or recipient access. The owner should confirm whether SMTP logs or provider delivery events are available.

## Other email triggers found

| Trigger | Call site | User-visible purpose | Delivery behavior observed |
| --- | --- | --- | --- |
| Password reset request | `routes/auth.js` | Sends a 30-minute reset link. | Mail error is logged; the public response is deliberately generic. |
| Staff invitation | `routes/users.js` | Sends the invite acceptance link. | Route awaits the sender; failure behavior needs full endpoint review. |
| Accept invitation | `routes/auth.js` | Sends a welcome message after activation. | Sent asynchronously; error is logged without changing the already-completed response. |
| Password reset/change | `routes/auth.js` | Sends a security confirmation. | Some paths send asynchronously and log failures. |
| Need status update | `routes/needs.js` | Notifies a requestor when status changes. | Send is asynchronous and failure is logged; request response is not blocked. |
| Report request | `routes/reports.js` | Sends summary or detailed report, with PDF for detailed mode. | Route behavior depends on format and awaits submission. **Potential defect:** `reports.js` calls `sendDetailedReportWithAttachment` at the detailed-report branch, but its visible import currently imports only `sendCustomEmail`; inspect/fix before relying on detailed email. |

The `sendInvitation` service exists, and its caller was found in `users.js`. A standalone `sendCustomEmail` helper has several report-related call sites.

## SMTP configuration and security notes

- Values come from backend environment variables, not from frontend configuration.
- The checked-in `.env.example` files contain placeholders; never replace them with real secrets in Git.
- `email.js` sets `tls.rejectUnauthorized` to `false`. This weakens SMTP certificate verification and should receive a focused security review before the mail transport is changed.
- The current source does not show a delivery retry queue or durable provider event tracking.
- Use a non-customer test mailbox and a non-production account when verifying email behavior.
- Never place reset/invitation URLs, email credentials, user addresses, or real report contents in logs or documentation.

## Failure diagnosis

- **Report query failure:** inspect route logs and database compatibility, especially union column types/collations and date bounds.
- **PDF build failure:** distinguish a PDFKit/render exception from a SQL failure. Verify the route returns the expected PDF headers only after a buffer exists.
- **Email transport failure:** verify SMTP host/port/security mode/account settings privately; do not print secret values.
- **Detailed email server error:** verify the report route imports every mail helper it calls. The current detailed branch appears to reference an unimported helper and can fail with a runtime `ReferenceError`.
- **Success response but missing inbox message:** API success only means the route considered submission successful; check SMTP/provider delivery status and recipient filtering.\n