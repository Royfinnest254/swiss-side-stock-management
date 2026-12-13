# ADR-004: PDFKit reports and Nodemailer SMTP

- **Status:** Current implementation documented; original decision rationale not established.
- **Decision date:** Unknown. Reconstructed from current source, not a historical meeting record.
- **Evidence:** `backend/src/services/reportPdf.js`, `backend/src/services/email.js`, `backend/src/routes/reports.js`, `backend/package.json`.

## Decision

The backend uses PDFKit to construct report PDFs in memory. Email messages are submitted using Nodemailer configured with SMTP environment variables. Report routes can provide generated PDF data to the email service as an attachment.

## Context

The app offers downloadable operational statements and report emails. PDF layout and SMTP submission are server-side responsibilities.

## Reasoning and alternatives

Library selection and current data flow are verifiable. The original reasons for selecting PDFKit, Nodemailer, or a particular SMTP provider are not established by repository evidence.

## Consequences

- Report rendering is implemented in JavaScript rather than relying on a separate report service.
- PDF content is composed from database result rows at request time.
- SMTP settings must be present and correct for sending email.
- A successful Nodemailer submission indicates acceptance by the configured transport, not proof of final inbox delivery.
- PDF generation and SMTP delivery can fail independently and need separate error reporting.

## Dependencies and modification risks

Changing report shape, PDF layout, or email attachments affects both download and email routes. Keep PDF error handling separate from SMTP error handling, and verify page boundaries, long text, empty result sets, and generated filenames after changes.\n