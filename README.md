# Flow

Flow lets customers request freight quotes and track shipments. The employee workspace handles inbound enquiries, quotations, approvals, shipment questions and follow-ups. It runs locally using React, JavaScript, Node.js, PostgreSQL and a single n8n workflow. Ollama provides optional local classification and draft writing.

A customer can ask “Where is my shipment?” and include the shipment reference in the subject. Flow checks the sender against the stored customer, looks up the shipment and prepares a reply. You can enable automatic replies for a specific customer and reference. Unmatched messages create a task for the team.

## How it works

```mermaid
flowchart LR
  A[Gmail or web inbox] --> B[One n8n workflow]
  B --> K{Enquiry or tracking?}
  K -->|Website or FLOW-QUOTE| L[Deduplicate, assign and check for missing details]
  L --> M[Website receipt or verified Gmail acknowledgement]
  M --> N[Employee rates and versioned quotation]
  N --> O{Approved and confirmed by employee?}
  O -->|Yes, original Gmail thread| H
  O -->|Website| P[Private quote preview and print]
  K -->|Tracking| C{Customer and shipment match?}
  C -->|No| D[Review task]
  C -->|Yes| E{Eligible status question?}
  E -->|Auto-reply enabled| F[Verified shipment template]
  E -->|Other requests| G[Draft and manager review]
  G -->|Approve and confirm| H[Delivery]
  F --> H
  H --> I[Outbox and activity log]
  B --> J[MiLog sync and overdue reminders]
```

The React dashboard talks to the Express API. The API stores jobs in PostgreSQL and passes job IDs to authenticated n8n webhooks. The workflow uses restricted database views. The API validates approvals, message IDs and shipment ownership before it acts.

## Run locally

Use Node.js 22.13 or newer, Docker with Compose, and an initialized n8n 2.x container named `n8n-local` with an owner account. The editor should be available at [localhost:5678](http://localhost:5678/). The app has been tested with n8n 2.49.6 and PostgreSQL 16.

```sh
npm ci
npm run setup
npm run up
npm run connect
```

1. Open [Flow](http://localhost:4340/). The home page is available without signing in. Use **Sign in** for the private workspace. Run `npm run password -- --operator` in a private terminal for the operator login. Administrative credentials are available locally with `npm run password`. The sign-in form starts blank.
2. For the sample below, switch from **Live workspace** to **Sample workspace**. Select **Inbox → Add email manually → Use a sample email → Process email**. Sample and live records are stored in separate database schemas. The sample outbox always stays local.
3. Open **Review draft**. Editing a reply requires fresh approval. Select **Approve reply**, then **Save locally → Save to local outbox**. Try an unknown sender to see the review task.
4. Open **n8n workflow** in the sidebar to inspect the connected workflow. The [portable workflow](automation/flow.json) contains credential references. The installer sets up the private API and database credentials. Gmail and MiLog are optional.

The site listens on loopback ports 4340 and 4337. Other computers cannot reach these links. Keep the database and internal API private. The setup command creates private settings in `.local/` unless an ignored `.private-path` points to another configuration directory. Store credentials and private keys outside version control. Keep the private settings and Docker volume together when migrating.

### Enquiries and quotations

- **Website** · Select **Get a quote** and enter the shipment details. The page returns an enquiry number. Website submissions are unverified. Their acknowledgement stays in the local outbox. The short form asks for contact, email, two locations, transport mode and cargo. Expand the optional section for additional information. The separate tracker uses the booking reference and matching customer email and shows the last recorded status.
- **Team** · Open [Enquiries](http://localhost:4340/#enquiries) in the live workspace. Open a case, review extracted fields and missing documents, assign an owner and copy the suggested request for missing details. Inbox messages link back to their enquiry. New cases are assigned to the operator by default.
- **Quotation builder** · Complete all eight shipment fields. Choose **Prepare quotation**, enter carrier, service, charges, currency, markup, terms and validity, then select **Create PDF**. Flow calculates the selling price from total cost plus markup. Gross margin is profit divided by selling price. The customer PDF excludes internal costs. Use **Download PDF** to review the attachment. **Team link** opens that version for a signed-in employee in the same workspace.
- **Approval** · Verify the preview, then approve the version. A new version, an updated enquiry or a customer reply invalidates an unsent approval. For verified Gmail enquiries, the approving employee can choose **Send PDF to customer** and then **Confirm and send PDF**. Flow checks the version, expiry, employee, recipient, thread and original sender again before delivery.
- **Follow-ups** · The workflow checks every 30 minutes for unanswered requests after 24 hours, sent quotes without a reply after 48 hours and quotes within two days of expiry. Reminders and suggested follow-ups stay in Flow. Review **Exceptions** and Gmail Sent when a receipt is missing. An uncertain delivery blocks repeat sends.
- **Individual accounts** · To provision a named employee on this Mac, run `npm run add-user -- alex "Alex Lee"` with the app running. Substitute the chosen username and name. Save the generated password privately when it appears. Each staff account can see the team inbox and approve quotations. Never share these credentials with customers.

### Quotation PDFs

Flow creates an A4 quotation with ReportLab inside the web container. The PDF lists the route, cargo, service, price, validity and terms. PostgreSQL stores the exact PDF bytes for each version. Approval records its digest. A changed document or an older workflow without attachment support blocks sending. A new approval is required after edits.

The n8n PDF branch converts the approved file into a Gmail attachment. The cover email invites the customer to reply if they want to proceed. Acknowledgements and shipment status updates continue as plain text. Gmail acceptance is recorded in the conversation, including the filename. A customer reply never books freight automatically.

Historical text quotations can be downloaded if the underlying details still match. The authenticated PDF copy action is limited to previously confirmed text deliveries, the original approving employee, an exact document digest and a single explicit confirmation. A second copy is blocked. For normal use, open **Quotations** to view the delivery and download the file.

### Local AI

Install Ollama on the Docker host and run `ollama pull qwen3.5:4b`, or choose an installed model supporting JSON schema output in `OLLAMA_MODEL`. If Ollama is unavailable, Flow uses labeled rules and templates. Automatic tracking replies use saved shipment facts. For enquiries, local analysis summarizes up to five inbound messages and suggests fields and next actions. The model selects approved wording for the internal draft. The customer cover email uses a fixed template. Server code supplies the recipient, prices, service, validity and terms.

## Gmail

Gmail intake and outbound delivery are disabled in a fresh installation. In the n8n editor, choose the same Gmail OAuth connection on the trigger, **Read original headers**, **Gmail · Send in thread** and **Gmail · Reply with PDF**. Keep Simplify off on the trigger. Review the Gmail search and **Test subject only?** filters before enabling the trigger and publishing. The portable Gmail filter defaults to `ML-10001`. The separate **FLOW-QUOTE subject?** branch runs first when enabled.

The trigger polls once per minute. It reads the plain text and attachment names for matching inbound messages. Duplicate message IDs are skipped. Keep the host and Docker services running while waiting for email.

For sender-only replies, set these fields in the private `.env` and run `npm run up`.

| Setting | Value |
| --- | --- |
| `ENABLE_GMAIL_SEND` | `true` to enable Gmail delivery |
| `GMAIL_FROM` | Connected Gmail address |
| `GMAIL_TEST_RECIPIENT` | One customer address matching the shipment |
| `GMAIL_TEST_REFERENCE` | Reference matching both n8n filters |
| `GMAIL_AUTO_STATUS_AFTER` | Leave blank for manual approval, or use the activation time in UTC ISO format to enable automatic replies for newer mail |

**Email enquiries** · To opt into automatic acknowledgement of new FLOW-QUOTE threads from any sender on a fresh install, set `FLOW_QUOTE_SCOPE=any` and `FLOW_QUOTE_AFTER` to the activation time in UTC ISO format in the private settings. Enable Gmail delivery and configure the connected mailbox above. Set the Gmail trigger search to `in:inbox -from:me {subject:"ML-10001" subject:"FLOW-QUOTE"}` and publish. A new subject such as `FLOW-QUOTE | Chennai to Dubai` starts an enquiry. Keep the tag when replying. New incoming messages on the same sender and thread update the case without another acknowledgement. Delivery uses the original From address only. Automated messages and uncertain deliveries are held. A website request cannot be released through this email route.

**Automatic updates.** Use **Inbox → Update shipment** to record the route, status, last reported location and ETA. Flow answers qualifying English tracking questions with a fixed template. It omits expired estimates and states when the location is unavailable. The map illustrates routes. Flow has no live GPS feed. After Gmail confirms delivery, the question appears under **Auto-replied**.

**Manual shipment replies.** An operator can edit drafts and manage tasks. A manager can approve a specific version and then select **Send via Gmail → Confirm Gmail send**. A local preview requires explicit confirmation to release. If a delivery result is uncertain, check Gmail Sent and the activity log before taking further action.

**SMTP.** An optional SMTP configuration uses `ENABLE_DELIVERY=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Use only one delivery method at a time.

## MiLog

Flow reads the connected request register through `GET /api/quotes`. Customer history can show registered requests matched by email. The separate, route-limited `POST /api/quotes` integration below is for authorized shipment requests. Website and FLOW-QUOTE enquiries, approvals, follow-ups and customer price offers stay in PostgreSQL. There is no general two-way CRM or live location feed.

- **Read requests.** Run `npm run pair` while the web service is stopped. Open [the pairing form](http://127.0.0.1:4337/) and enter a key scoped to **Requests & shipments — read** from [MiLog integrations](https://portal.milog.org/integration). Restart Flow. It checks the register on startup, when you select **Sync now**, and every 30 minutes.
- **Create requests.** After pairing for reads, run `npm run pair-writer` and use the [temporary form](http://127.0.0.1:4339/) to store a separate **Requests & shipments — write** key. Add allowed routes to `MILOG_ROUTES` in private settings and run `npm run up`. An empty mapping disables creation.
- **Prevent duplicates.** A local shipment can link to one submission. A MiLog receipt or CRM lead does not confirm a registered quote. Flow reports confirmation when the register returns the matching ID. Uncertain submissions are held for review.
- **Import shipments.** Use **Shipments → Import CSV** and the [CSV template](public/shipments.csv). One import accepts up to 500 rows. An existing reference can be updated only for the same customer address.

Example route for a controlled integration test

```dotenv
MILOG_ROUTES='{"ML-10001":{"origin":"Chennai","destination":"Dubai","mode":"Ocean","from":"IN","to":"AE","test":true}}'
```

The test flag labels a submission in the connected MiLog account. It can create a real CRM record. Only verified booking and quotation inquiries are eligible for automatic creation on configured routes. Other requests require a manager action. Flow sends the customer name, business email, route, mode and generated label to MiLog. It does not book freight or quote prices.

## Development and testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run Vite at [localhost:5173](http://127.0.0.1:5173/) with API proxying |
| `npm run build` | Build the React frontend |
| `npm test` | Run unit tests |
| `npm run test:status` | Test Gmail replies, PDF approval and attachment integrity, duplicate prevention, receipt handling and reminders in disposable offline containers after building the Docker images |
| `npm run test:integration` | Add synthetic emails and tasks to a running sample workspace with the default seed records |
| `npm run workflow` | Regenerate [automation/flow.json](automation/flow.json) from [automation/build.js](automation/build.js) |
| `npm run status` | Check local containers |
| `npm run stop` | Stop Flow and its database while keeping n8n running |

The normal connect command preserves an installed workflow. Back up changes before using `npm run connect -- --replace`. That flag replaces the workflow with the portable template and disables its Gmail trigger. Existing installations can preserve their original stack, volume and workflow identifiers using the settings in [.env.example](.env.example).

## Source layout

| Directory | Contents |
| --- | --- |
| [src](src) | React public website, dashboard, quote builder, inbox and tasks |
| [server](server) | Express routes, PostgreSQL schema, AI, status rules, Gmail validation and MiLog integration |
| [automation](automation) | Single n8n workflow and generator |
| [scripts](scripts) | Local setup, Compose wrapper, credential pairing and workflow installation |
| [tests](tests) | Unit tests, offline delivery checks and integration tests |

Map geometry comes from Natural Earth via world-atlas. The interface uses Inter and Lucide.

The homepage photograph was generated with the built-in image generation tool. See the [image prompt](docs/hero-prompt.md).
