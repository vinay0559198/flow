# Flow

Flow helps freight teams answer shipment questions and follow up on customer email. It runs locally using React, JavaScript, Node.js, PostgreSQL and a single n8n workflow. Ollama provides optional local classification and draft writing.

A customer can ask “Where is my shipment?” and include the shipment reference in the subject. Flow checks the sender against the stored customer, looks up the shipment and prepares a reply. You can enable automatic replies for a specific customer and reference. Unmatched messages create a task for the team.

## How it works

```mermaid
flowchart LR
  A[Gmail or web inbox] --> B[One n8n workflow]
  B --> C{Customer and shipment match?}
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

1. Open [Flow](http://127.0.0.1:4337/) and sign in as **manager**. Run `npm run password` in a private terminal for the generated password. For the **operator** account, use `npm run password -- --operator`.
2. Start in **Sample workspace**. Select **Process email → Use a sample email → Process email**. Sample and live records are stored in separate database schemas. The sample outbox always stays local.
3. Open **Review draft**. Editing a reply requires fresh approval. Select **Approve reply**, then **Save locally → Save to local outbox**. Try an unknown sender to see the review task.
4. Open **n8n workflow** in the sidebar to inspect the connected workflow. The [portable workflow](automation/flow.json) contains credential references. The installer sets up the private API and database credentials. Gmail and MiLog are optional.

The dashboard runs on loopback port 4337. Keep the database and internal API private. The setup command creates private settings in `.local/` unless an ignored `.private-path` points to another configuration directory. Store credentials and private keys outside version control. Keep the private settings and Docker volume together when migrating.

### Local AI

Install Ollama on the Docker host and run `ollama pull qwen3.5:4b`, or choose an installed model supporting JSON schema output in `OLLAMA_MODEL`. If Ollama is unavailable, Flow uses labeled rules and templates. Automatic tracking replies use saved shipment facts.

## Gmail

Gmail intake and outbound delivery are disabled in a fresh installation. In the n8n editor, choose the same Gmail OAuth connection on the trigger, **Read original headers** and **Gmail · Send in thread**. Keep Simplify off on the trigger. Review the Gmail search and **Test subject only?** filters before enabling the trigger and publishing. Both filters default to `ML-10001`.

The trigger polls once per minute. It reads the plain text and attachment names for matching inbound messages. Duplicate message IDs are skipped. Keep the host and Docker services running while waiting for email.

For sender-only replies, set these fields in the private `.env` and run `npm run up`.

| Setting | Value |
| --- | --- |
| `ENABLE_GMAIL_SEND` | `true` to enable Gmail delivery |
| `GMAIL_FROM` | Connected Gmail address |
| `GMAIL_TEST_RECIPIENT` | One customer address matching the shipment |
| `GMAIL_TEST_REFERENCE` | Reference matching both n8n filters |
| `GMAIL_AUTO_STATUS_AFTER` | Leave blank for manual approval, or use the activation time in UTC ISO format to enable automatic replies for newer mail |

**Automatic updates.** Use **Inbox → Update shipment** to record the route, status, last reported location and ETA. Flow answers qualifying English tracking questions with a fixed template. It omits expired estimates and states when the location is unavailable. The map illustrates routes. Flow has no live GPS feed. After Gmail confirms delivery, the question appears under **Auto-replied**.

**Manual replies.** An operator can edit drafts and manage tasks. A manager can approve a specific version and then select **Send via Gmail → Confirm Gmail send**. A local preview requires explicit confirmation to release. If a delivery result is uncertain, check Gmail Sent and the activity log before taking further action.

**SMTP.** An optional SMTP configuration uses `ENABLE_DELIVERY=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Use only one delivery method at a time.

## MiLog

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
| `npm run test:status` | Test automatic replies and duplicate prevention in disposable offline containers after building the Docker images |
| `npm run test:integration` | Add synthetic emails and tasks to a running sample workspace with the default seed records |
| `npm run workflow` | Regenerate [automation/flow.json](automation/flow.json) from [automation/build.js](automation/build.js) |
| `npm run status` | Check local containers |
| `npm run stop` | Stop Flow and its database while keeping n8n running |

The normal connect command preserves an installed workflow. Back up changes before using `npm run connect -- --replace`. That flag replaces the workflow with the portable template and disables its Gmail trigger. Existing installations can preserve their original stack, volume and workflow identifiers using the settings in [.env.example](.env.example).

## Source layout

| Directory | Contents |
| --- | --- |
| [src](src) | React dashboard, inbox, shipment forms, drafts and tasks |
| [server](server) | Express routes, PostgreSQL schema, AI, status rules, Gmail validation and MiLog integration |
| [automation](automation) | Single n8n workflow and generator |
| [scripts](scripts) | Local setup, Compose wrapper, credential pairing and workflow installation |
| [tests](tests) | Unit tests, offline delivery checks and integration tests |

Map geometry comes from Natural Earth via world-atlas. The interface uses Inter and Lucide.
