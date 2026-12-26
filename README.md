# Flow

## Project description

Flow helps freight forwarders turn a customer email or website request into a quotation. It collects shipment details, flags missing information and creates a task for the team. An employee enters the rates, checks the customer PDF and decides when to send it.

For example, a customer asks for a price to move 50 cartons from Chennai to Dubai. Flow can acknowledge the email, put the route and cargo into an enquiry and remind the team to follow up. Once the shipment is booked, the customer can check its last recorded location and estimated arrival.

The customer website and staff dashboard use React and JavaScript. A Node.js API, PostgreSQL and [one n8n workflow](automation/flow.json) run locally. Gmail, MiLog and the Ollama language model are optional.

[Get started](#how-to-use-flow) · [Change the local LLM](#change-the-local-llm) · [Connect Gmail](docs/integrations.md#gmail-enquiries) · [Connect MiLog](docs/integrations.md#milog) · [Development](#development)

## How to use Flow

If Flow is already running, go straight to [your first quotation](#create-your-first-quotation). You can try the entire website-to-PDF process without connecting a mailbox or downloading an AI model.

### Start the local services

Install Git, Node.js 22.13 or newer, and Docker with Compose. Flow expects a running n8n 2.x container named `n8n-local` with an owner account. Skip the Docker command if you already have that container running.

```sh
docker run -d --name n8n-local \
  -p 127.0.0.1:5678:5678 \
  -v n8n_data:/home/node/.n8n \
  n8nio/n8n:2.49.6
```

Open [n8n](http://localhost:5678/) and finish creating the owner account. Then run these commands in a terminal with access to this repository.

```sh
git clone https://github.com/vinay0559198/flow.git
cd flow
npm ci
npm run setup
npm run up
npm run connect
```

`setup` generates private settings and passwords. `up` starts the web app and PostgreSQL. `connect` joins n8n to Flow’s Docker network, installs credentials for the internal API and database views, and publishes the workflow. It preserves an existing installation.

### Sign in as an employee

Run this in a private, interactive terminal from the `flow` directory to see the generated operator login.

```sh
npm run password -- --operator
```

Open [Flow](http://localhost:4340/) and choose **Sign in**. Use **Live workspace** for website requests and incoming Gmail. The separate **Sample workspace** keeps its outbox local. Choose **n8n workflow** in the sidebar to see how the automation runs. See [staff access](docs/integrations.md#staff-access) to add a colleague or retrieve a manager login.

Customers can request quotes and track bookings without signing in. The default website runs on the local computer only.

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

1. With a manager account, open [Shipments](http://localhost:4340/#ships) in **Live workspace** and choose **Add shipment**. Enter a reference, customer name and email, route, transport mode and status. Add the latest location and ETA when known, then select **Save shipment**.
2. On the customer website, select **Track shipment** and enter that reference and the matching email. Flow shows the last saved information. It has no live GPS feed.
3. To answer “Where is my shipment?” by email, [configure tracking replies](docs/integrations.md#shipment-replies) for the intended customer and reference.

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
| `npm run test:status` | Test replies, PDF approval, delivery and reminders in disposable offline containers after building the Docker images |
| `npm run test:integration` | Add synthetic emails and tasks to a running sample workspace with its original seed data |
| `npm run workflow` | Regenerate [automation/flow.json](automation/flow.json) from [automation/build.js](automation/build.js) |
| `npm run status` | Check Flow containers |
| `npm run stop` | Stop Flow and its database while keeping n8n running |

The [React frontend](src), [Express server](server), [n8n workflow](automation), [setup scripts](scripts) and [tests](tests) are in separate folders. Flow uses Inter, Lucide and Natural Earth map geometry via world-atlas. The homepage photograph was generated with [this prompt](docs/hero-prompt.md).
