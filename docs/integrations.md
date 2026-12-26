# Flow integration guide

[Back to the README](../README.md) · [Sample inbox](#sample-inbox) · [Gmail](#gmail-enquiries) · [Tracking](#shipment-replies) · [MiLog](#milog)

The website and staff workspace run without Gmail, MiLog or Ollama. Start with the [local quotation example](../README.md#create-your-first-quotation). The settings below enable external services and can result in real emails or real MiLog records.

## Staff access

Run these commands from the repository root in a private terminal. Save generated passwords privately.

| Command | Use |
| --- | --- |
| `npm run password -- --operator` | Display the operator login for enquiries, quotations, draft editing and tasks |
| `npm run password` | Display the manager login for shipment maintenance, manual shipment reply approvals and MiLog actions |
| `npm run add-user -- alex "Alex Lee"` | Create a named operator while Flow is running and display the generated password once |

Employees can review the team inbox and approve freight quotations. The same employee must confirm delivery of the approved PDF. Manual replies about existing shipments have a separate manager approval step.

## Sample inbox

1. Sign in and change **Live workspace** to **Sample workspace** in the sidebar. Sample data lives in a separate database schema. Its outbox stays local.
2. On a fresh installation, open **Inbox → Add email manually → Use a sample email → Process email**. If sample records were cleared, add a sample shipment first with a manager account. You can also type a message manually. Include the reference and use the customer address from that shipment.
3. Check **Summary** for the classification engine and open **Review draft**. If the sender or shipment cannot be matched, look for a review task instead.
4. To try the approval steps as a manager, choose **Approve reply → Save locally → Save to local outbox**. Editing a reply requires fresh approval.

## Gmail enquiries

The [portable workflow](../automation/flow.json) ships with the Gmail trigger disabled. Enabling `FLOW_QUOTE_SCOPE=any` allows automatic acknowledgements to eligible new senders. Use a test mailbox if you are learning the workflow.

### Connect the mailbox

1. In Flow’s sidebar, open **n8n workflow**. Select the same Gmail OAuth credential on **Gmail · connect OAuth**, **Read original headers**, **Gmail · Send in thread** and **Gmail · Reply with PDF**. Keep **Simplify** off on the trigger.
2. For enquiries only, use `in:inbox -from:me subject:"FLOW-QUOTE"` as the Gmail trigger search. If you also want the shipment route below, use `in:inbox -from:me {subject:"ML-10001" subject:"FLOW-QUOTE"}`. The **FLOW-QUOTE subject?** branch runs before **Test subject only?**.
3. Use [the settings path command](../README.md#change-the-local-llm) to find the private `.env` file. Set the values below. Replace both placeholders before restarting. Run `node -p "new Date().toISOString()"` to get a current UTC activation time.
4. Run `npm run up`. Enable the Gmail trigger and publish the workflow in n8n. Keep the computer, Docker and n8n running. Send a [new test email](../README.md#test-with-a-customer-email) after activation.

```dotenv
ENABLE_DELIVERY=false
ENABLE_GMAIL_SEND=true
GMAIL_FROM=<connected Gmail address>
FLOW_QUOTE_SCOPE=any
FLOW_QUOTE_AFTER=<UTC activation time>
```

The trigger polls once per minute. Flow processes plain text and attachment names, skips duplicate message IDs and acknowledges each eligible new Gmail thread once. A reply from the same sender on the same thread updates the enquiry. Keep `FLOW-QUOTE` in the subject. Flow verifies the original sender before replying. Automated messages and uncertain deliveries are held for review.

### Review and send a quotation

Open the case in **Enquiries**. Check missing fields, confirm the owner and use **Copy draft** if you need to ask for details. Flow assigns new cases to the operator by default. Completing all eight shipment fields unlocks **Prepare quotation**.

The quotation builder adds markup to total cost. Gross margin is profit divided by selling price. **Create PDF** produces an A4 quotation with route, cargo, service, price, validity and terms. PostgreSQL stores each version. **Team link** opens that version for a signed-in colleague in the same workspace.

Review **Download PDF** before **Approve PDF**. The server checks the approved document, expiry, employee, sender, recipient and thread again when you select **Send PDF to customer → Confirm and send PDF**. n8n attaches the approved file in the original thread. The cover message invites the customer to reply to proceed. The customer’s reply does not book freight.

For a previously confirmed text-only quote, Flow can issue one PDF copy if the details still match. The original approving employee must confirm that version and document. A workflow without PDF support blocks attachment delivery.

### Follow-ups and delivery issues

Every 30 minutes, the workflow checks for unanswered requests after 24 hours, sent quotes without a reply after 48 hours and quotes within two days of expiry. Reminders and suggested follow-ups stay in Flow.

If an acknowledgement is missing, check **Live workspace**, the Gmail trigger, the subject filter and the activation time. Check **More tools → Issues to check** and Gmail Sent before attempting another delivery. Flow blocks repeat sends when it cannot confirm the previous result.

## Shipment replies

1. Add or update a live shipment with the customer’s actual email and reference. Create a booking for `ML-10001` first if you want to use the example reference.
2. Set `ENABLE_GMAIL_SEND=true`, `ENABLE_DELIVERY=false` and `GMAIL_FROM` as described above. For tracking alone, leave `FLOW_QUOTE_SCOPE` and `FLOW_QUOTE_AFTER` blank. Include the shipment reference in the Gmail trigger search and in **Test subject only?**.
3. Set these additional values in the private settings file. Apply changes with `npm run up` and publish any n8n edits.

| Setting | Value |
| --- | --- |
| `GMAIL_TEST_RECIPIENT` | One customer address matching the live shipment and different from the connected mailbox |
| `GMAIL_TEST_REFERENCE` | The reference in both n8n filters, for example `ML-10001` |
| `GMAIL_AUTO_STATUS_AFTER` | Leave blank for manual approval. To enable automatic replies, enter the current UTC timestamp before sending a new test message. |

From the configured customer address, send a new email with subject `ML-10001` and body “Where is my shipment?” For a qualifying English tracking question, automatic mode uses the last reported location, status and current ETA. Flow omits stale dates and says when the location is unknown. Update the saved facts through **Inbox → Update shipment**. Confirmed automatic responses appear under **Auto-replied**.

For manual delivery, a manager reviews and approves the exact draft, then chooses **Send via Gmail → Confirm Gmail send**. A local preview needs a separate confirmation to release. For SMTP delivery of manual replies, disable Gmail sending and configure `ENABLE_DELIVERY=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Use only one delivery method at a time.

## MiLog

Flow reads the MiLog request register through `GET /api/quotes`. Customer history can match registered requests by email. Website forms, `FLOW-QUOTE` enquiries, customer price offers and approvals stay in Flow’s database.

### Read requests

1. In [MiLog integrations](https://portal.milog.org/integration), create a key scoped to **Requests & shipments — read**.
2. Run `npm run stop`, then `npm run pair`. The temporary [pairing form](http://127.0.0.1:4337/) needs the web app’s port.
3. Enter the key in the form and wait for confirmation. Run `npm run up`. Flow checks the register at startup, every 30 minutes and when you select **Sync now**.

### Create requests on selected routes

After pairing for reads, run `npm run pair-writer` and enter a separate **Requests & shipments — write** key in the [temporary form](http://127.0.0.1:4339/). Configure allowed references and routes in the private `.env` file and run `npm run up`. Keep `MILOG_ROUTES='{}'` to disable creation.

**The example below can create a real CRM record.** The `test` flag labels a submission in the connected account.

```dotenv
MILOG_ROUTES='{"ML-10001":{"origin":"Chennai","destination":"Dubai","mode":"Ocean","from":"IN","to":"AE","test":true}}'
```

Only verified booking and quotation enquiries on enabled shipment routes qualify for automatic creation. Other submissions require manager action. Flow sends the customer name, business email, route, mode and generated label through `POST /api/quotes`. It does not book freight or set a price.

One local shipment can link to one submission. A receipt or CRM lead alone does not confirm a registered quote. Flow waits for the matching ID in the register and holds uncertain submissions for review.

To import local bookings, choose **Shipments → Import CSV** and use the [CSV template](../public/shipments.csv). Each import accepts up to 500 rows. An existing reference can be updated only for the same customer address.

## Maintaining the installation

- The application listens on loopback ports 4340 and 4337. Keep the database and internal API private. Preserve private settings, pairing files and the Docker volume together when migrating.
- `npm run connect` preserves the installed workflow. Use `npm run connect -- --replace` only after backing up your n8n edits. It installs the portable template and disables the Gmail trigger. Review and restore your Gmail configuration before enabling it again.
- If the workflow appears in the editor but webhooks are unavailable after the first install, check publication and restart the dedicated n8n container when it is safe to interrupt its workflows. Existing installations can retain stack, volume and workflow identifiers using the settings in [.env.example](../.env.example).
