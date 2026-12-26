# Flow

## Project description

Flow is a local freight forwarding assistant. It turns Gmail messages and website requests into enquiries, assigns follow-up tasks and helps employees prepare PDF quotations. It connects to [MiLog](https://milog.org/free-freight-forwarding-software/) so the owner can submit verified enquiries to the CRM and check the request register.

For example, a customer emails a request to move 50 cartons from Chennai to Dubai. Flow acknowledges the email and highlights missing details. An employee checks the rates, approves the PDF and confirms delivery in the original Gmail thread. The owner can also send the contact and route to MiLog without retyping them. After booking, Flow can answer tracking questions using the last saved shipment information.

The website uses React and JavaScript. Node.js, PostgreSQL and [one n8n workflow](automation/flow.json) run locally. You can try the website and PDF builder before connecting Gmail, MiLog or a local Ollama model.

[Install](#how-to-install-flow) · [How to use Flow](#how-to-use-flow) · [Employee accounts](#invite-an-employee) · [Gmail](docs/integrations.md#gmail-enquiries) · [MiLog](#milog) · [Change the local LLM](#change-the-local-llm)

## How to install Flow

### Start the local services

Install Git, Node.js 22.13 or newer, and Docker with Compose. Flow expects a running n8n 2.x container named `n8n-local` with an owner account. Skip the Docker command if you already have that container running.

```sh
docker run -d --name n8n-local \
  -p 127.0.0.1:5678:5678 \
  -v n8n_data:/home/node/.n8n \
  n8nio/n8n:2.49.6
```

Open [n8n](http://localhost:5678/) and create your **n8n** owner account. Flow has a separate sign-in. Run these commands from a private terminal. If you downloaded a ZIP, extract it and open the folder containing `package.json`, then start with `npm ci`.

```sh
git clone https://github.com/vinay0559198/flow.git
cd flow
npm ci
npm run local
```

`npm run local` creates private settings, starts the app and PostgreSQL, connects the local n8n container and installs the [single workflow](automation/flow.json). It keeps existing workflow edits. On a new installation the last step prints a **setup code**. Keep this terminal open.

### Create the first account

1. Open [Flow sign-in](http://localhost:4340/#home). A new installation shows **Create your workspace**.
2. Paste the **setup code** from the terminal. It works once for 15 minutes. If it expires, run `npm run account` in the Flow folder.
3. Enter your name, choose a username such as `alex.lee` and choose a password of at least 12 characters. Use the eye icon to check what you typed.
4. Select **Create workspace**. You are signed in as the owner. Save your password in your password manager. Use these credentials next time.

**Upgrading an existing copy?** Keep the same private settings and database volume. Run `npm ci` and `npm run local` from the updated folder. Your existing usernames and passwords continue to work. If you previously used the generated login, use the [owner recovery steps](#reset-or-change-a-password) to choose a memorable password.

## How to use Flow

**Everyone chooses their own password.** There is no shared password in GitHub. Each installation has its own users, freight data and connections. A fresh copy on another computer starts a separate workspace.

| Who are you? | Where to start |
| --- | --- |
| Installing Flow for the first time | [Start Flow](#start-the-local-services) and create the owner account. |
| Joining an existing team | Ask the owner for an invite code. Open [Sign in](http://localhost:4340/#home) on the computer running Flow and select **Create account**. |
| Returning employee | Use your Flow username and password. If needed, [reset your password](#reset-or-change-a-password). |
| Customer | Use [Get a quote or Track shipment](http://localhost:4340/) without signing in. |

This version runs on one computer. Anyone using the team workspace must open the same installation. A GitHub link shares the source code. It does not host the website or grant access to your inbox.

### Invite an employee

1. **Owner** — Open **Team access** in the dashboard sidebar. Enter the employee’s name and click **Create invite**. Copy the code and give it privately to that person. It works once within 24 hours.
2. **Employee** — Use a separate browser profile or ask the owner to sign out. Open [Sign in](http://localhost:4340/#home), select **Create account** and paste the invite code. Enter your full name, choose your own username and password, and click **Create account**.
3. **Start working** — Use **Live workspace** for website enquiries and Gmail. **Sample workspace** has separate records and keeps its outbox local. A new employee can see the team inbox and approve and send quotations. Invite only people you trust with that access.

### Reset or change a password

| Situation | What to do |
| --- | --- |
| Already signed in | Click your name → **Change password**. Enter your current password and choose a new one. |
| Employee forgot their password | The owner opens **Team access → Create reset code** beside the employee. The employee selects **Forgot password?** on the sign-in page and enters the code, username and new password. |
| Owner forgot their login | With Flow running, open [Flow-login.command](Flow-login.command) from Finder on the host Mac, or run `npm run account` from the project folder. Use the displayed username and code under **Forgot password?** |

Reset codes work once for 15 minutes. Changing the password signs out other sessions for that account. The owner can revoke unused codes in **Team access**. The eye icon shows only the password being typed.

### Connect your own accounts

| Service | How to connect |
| --- | --- |
| **n8n** | Open **n8n workflow** in the sidebar to see the workflow installed by `npm run local` in your own n8n instance. |
| **Gmail** | In your n8n editor, connect the Gmail account you want Flow to monitor. Use the same OAuth credential on all four Gmail nodes. [Set the mailbox, subject filter and activation time](docs/integrations.md#gmail-enquiries) before enabling the trigger. |
| **MiLog** | Sign in to your own [MiLog integrations](https://portal.milog.org/integration). Follow the [MiLog setup and test](#milog) below. Reading and submitting use separate keys. |
| **Local AI** | Install Ollama and [choose a local model](#change-the-local-llm). This is optional. |

Gmail and MiLog are shared workspace connections. Employees sign in with their own Flow accounts. Never put Gmail passwords, OAuth credentials, API keys or the generated private `.env` file in GitHub. You can try a local quotation before connecting any external account.

### Create your first quotation

| Shipment field | Example |
| --- | --- |
| From and to | Chennai, India → Dubai, UAE |
| Transport | Ocean freight |
| Cargo | 50 cartons of cotton garments |
| Total weight | 500 kg |
| Dimensions | 60 × 40 × 40 cm per carton |
| Pickup date | Choose a future date |
| Shipping documents | Commercial invoice and packing list |

1. **Request a price.** On the [customer website](http://localhost:4340/#welcome), choose **Get a quote**. Enter a name and email, then use the example above. Expand the optional details so the team can prepare a quotation immediately.
2. **Find the request.** Select **Request a quote** and save the enquiry number. Open [Enquiries](http://localhost:4340/#enquiries) in **Live workspace** and select that number. Use **Edit details** to fill any gaps and **Save changes**.
3. **Enter rates.** Choose **Prepare quotation**. For this exercise, use a fictional carrier, port-to-port service, USD 500 base freight, USD 50 origin charges, USD 50 destination charges, zero other charges and 10% markup. Set a future validity date and enter the terms.
4. **Check the PDF.** Select **Create PDF**, then **Download PDF**. The customer total should be **USD 660.00**. Internal costs and profit stay in Flow. Select **Approve PDF** after checking the details.

Website requests stay local because the supplied address is unverified. For a verified Gmail enquiry, the employee who approved the current version can choose **Send PDF to customer** and **Confirm and send PDF**. Editing the enquiry, changing the quote or receiving a customer reply invalidates an unsent approval.

### Test with a customer email

After [connecting Gmail](docs/integrations.md#gmail-enquiries), start a **new thread from a different mailbox**. Send it to the Gmail address shown in Flow’s live Inbox. Use the subject `FLOW-QUOTE – Chennai to Dubai` and paste this message.

```text
Hello,

Please send a freight quotation for the following shipment.

Origin: Chennai, India
Destination: Dubai, UAE
Mode: Ocean
Cargo: 50 cartons of cotton garments
Weight: 500 kg
Dimensions: 60 x 40 x 40 cm per carton
Pickup date: Next Monday
Documents: Commercial invoice and packing list

Please include your transit time and any exclusions.

Thank you,
Alex
```

n8n checks Gmail once a minute. Look for one acknowledgement in the sender’s inbox and one new case in [Enquiries](http://localhost:4340/#enquiries). Replying in that thread with `FLOW-QUOTE` still in the subject updates the same case. The team controls PDF approval and delivery.

### Track a shipment

A booking needs its own shipment reference. A quote enquiry number such as `ENQ-…` only identifies the request.

1. As the workspace owner, open [Shipments](http://localhost:4340/#ships) in **Live workspace** and choose **Add shipment**. Enter a reference, customer name and email, route, transport mode and status. Add the latest location and ETA when known, then select **Save shipment**.
2. On the customer website, select **Track shipment** and enter that reference and the matching email. Flow shows the last saved information. It has no live GPS feed.
3. To answer “Where is my shipment?” by email, [configure tracking replies](docs/integrations.md#shipment-replies) for the intended customer and reference.

## MiLog

**Where does the enquiry appear?** A submission can appear in [MiLog CRM → Contacts](https://portal.milog.org/crm) as a **Lead** while the [request register](https://portal.milog.org/crm/requests) still shows zero quotes. Search Contacts by the Flow reference, including the `ENQ-` prefix. A lead does not book a shipment or send a price.

### Connect your MiLog account

1. Sign in to your own [MiLog integrations](https://portal.milog.org/integration) and create a **Requests & shipments — read** key. Use the same MiLog workspace for both keys.
2. In the Flow project folder, run `npm run stop` and then `npm run pair`. Paste the read key in the [temporary local form](http://127.0.0.1:4337/). Wait for confirmation. The form uses Flow’s API port while the app is stopped.
3. To submit enquiries, create a separate **Requests & shipments — write** key. Run `npm run pair-writer` and enter it in the [local write-key form](http://127.0.0.1:4339/). Skip this step for read-only access.
4. Run `npm run up`. As the owner, open [Flow → MiLog](http://localhost:4340/#milog) in **Live workspace** and choose **Sync now**. A successful result with zero requests means the register returned an empty list. The workflow also checks every 30 minutes.

Pair keys only once per installation. Keep them in Flow’s private pairing folder. Never paste them into source files, the README or the n8n workflow export.

### Submit a Gmail enquiry

1. [Connect Gmail](docs/integrations.md#gmail-enquiries) and [send a new test email](#test-with-a-customer-email). Wait for the acknowledgement.
2. In **MiLog → Gmail enquiries**, select **Open enquiry → Review for MiLog**. Check the contact, route and transport mode. Enter two-letter country codes, for example `IN` and `AE`.
3. Leave **Label as a test** checked for a test. **Confirm submission** can create a real CRM entry even with that label. Only the owner can confirm. Flow shares the name, email, reference, route and mode. Prices, attachments and the email body stay out of MiLog.
4. Check the result in Flow and search the reference in **MiLog → CRM → Contacts**. Acknowledging the email, sending the customer PDF and choosing **Sync now** are separate actions. None submits a new Gmail enquiry.

| Flow shows | What to do |
| --- | --- |
| In Flow only | The owner can review the enquiry and decide whether to submit it. |
| Receipt saved · Register unconfirmed | MiLog returned an ID. Check CRM Contacts and use **Sync now** later. Flow blocks duplicate submissions. |
| Quote in register | The most recent successful register check returned the matching ID. |
| Delivery uncertain | Check MiLog before taking further action. Flow blocks another submission to prevent duplicates. |

Website forms stay local. Automatic creation for an existing shipment uses separate [opt-in shipment routes](docs/integrations.md#create-requests-on-selected-routes). Leave `MILOG_ROUTES='{}'` for manual enquiry submissions only.

## Change the local LLM

**Edit `OLLAMA_MODEL` in `.local/.env` on a new installation.** Flow reads this value in the Node.js server. Switching Ollama models requires no React or n8n edits.

1. **Find the active settings file.** Some installations use a private folder selected by `.private-path`. Run this from the repository root to print only the settings file path.

   ```sh
   node --input-type=module -e "import { dir } from './scripts/private-dir.js'; console.log(dir + '/.env')"
   ```

2. **Choose a model.** Start Ollama on the Docker host. Use `ollama list` to see installed names and tags. Choose a model that supports structured JSON output. If your list includes `qwen2.5:7b`, for example, you can set `OLLAMA_MODEL=qwen2.5:7b`. To install the project default, run `ollama pull qwen3.5:4b`.

3. **Edit the existing entries** in the private file from step 1. Replace `qwen3.5:4b` with the exact name and tag from `ollama list`. Change `OLLAMA_URL` only if your Ollama server runs at a different address reachable from the web container.

   ```dotenv
   OLLAMA_MODEL=qwen3.5:4b
   OLLAMA_URL=http://host.docker.internal:11434
   ```

4. **Apply and verify.** Run `npm run up` and refresh Flow. Click the n8n status button at the bottom of the sidebar to open **Connections**. The Ollama line shows the configured model when the server is reachable. For an actual model check, process a test message in [the sample inbox](docs/integrations.md#sample-inbox) and look for the model name beside **Summary**.

[.env.example](.env.example) supplies defaults when `npm run setup` first creates the private file. Editing that template leaves existing installations unchanged. Keep the private file out of Git. Only use an Ollama endpoint you trust with customer messages.

**What the model does.** Flow uses Ollama to classify and summarize messages, suggest missing fields and draft responses. If the model is offline or returns unusable data, Flow falls back to local rules and templates. Employees supply prices. Automatic tracking replies use stored shipment facts.

**For developers.** [server/ai.js](server/ai.js) calls Ollama’s `/api/chat` endpoint and validates structured responses. [server/desk.js](server/desk.js) handles enquiry analysis and quotation wording. [server/index.js](server/index.js) checks `/api/tags` for the dashboard. A provider with a different API needs changes to the request, response handling and health check.

## Workflow and integrations

```mermaid
flowchart TD
  A[Website form or Gmail enquiry] --> B[Create or update enquiry]
  B --> C[Assign tasks and flag missing details]
  B -->|Verified Gmail and owner confirmation| M[Submit to MiLog CRM]
  M --> N[Save receipt and check request register]
  C --> D[Employee enters rates and reviews PDF]
  D --> E{Approved version}
  E -->|Website| F[Download locally]
  E -->|Verified Gmail and employee confirmation| G[Reply in original thread]
  H[Shipment email] --> I{Eligible for automatic reply}
  I -->|Yes| J[Reply with verified shipment information]
  I -->|No| K[Draft or review task]
```

The [integration guide](docs/integrations.md) covers staff access, sample emails, Gmail filters, shipment replies, MiLog permissions, PDF delivery and follow-up reminders. The API stores jobs in PostgreSQL and passes job IDs to authenticated webhooks. The workflow reads restricted database views. Keep internal services and private settings local.

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run Vite at [localhost:5173](http://127.0.0.1:5173/) with API proxying |
| `npm run build` | Build the React frontend |
| `npm test` | Run unit tests |
| `npm run test:status` | Test setup, invitations, password recovery, replies, PDF approval, delivery and reminders in disposable offline containers after building the Docker images |
| `npm run test:integration` | Add synthetic emails and tasks to a running sample workspace using [test accounts](docs/integrations.md#testing-an-installation) |
| `npm run workflow` | Regenerate [automation/flow.json](automation/flow.json) from [automation/build.js](automation/build.js) |
| `npm run status` | Check Flow containers |
| `npm run stop` | Stop Flow and its database while keeping n8n running |

The [React frontend](src), [Express server](server), [n8n workflow](automation), [setup scripts](scripts) and [tests](tests) are in separate folders. Flow uses Inter, Lucide and Natural Earth map geometry via world-atlas. The homepage photograph was generated with [this prompt](docs/hero-prompt.md).
