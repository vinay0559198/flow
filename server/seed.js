// Synthetic examples, kept in the demo schema only. All addresses use .example.
const routes = [
  ['ML-40817', 'Nordic Timber', 'Sofia Lind', 'Tallinn', 'Warsaw', 'Road', 'In transit', 2],
  ['ML-40822', 'Atlas Interiors', 'Marcus Chen', 'Rotterdam', 'Riga', 'Ocean', 'Delivered', -1],
  ['ML-40831', 'Meridian Textiles', 'Priya Sharma', 'Mumbai', 'Hamburg', 'Ocean', 'In transit', 9],
  ['ML-40839', 'Pacifica Imports', 'James Wilson', 'Shanghai', 'Los Angeles', 'Ocean', 'Delayed', 6],
  ['ML-40844', 'Helix Medical', 'Elena Rossi', 'Milan', 'Dubai', 'Air', 'Customs', 1],
  ['ML-40850', 'Summit Retail', 'Alex Morgan', 'Singapore', 'Rotterdam', 'Ocean', 'In transit', 12],
  ['ML-40856', 'BluePeak Electronics', 'Daniel Kim', 'Seoul', 'Frankfurt', 'Air', 'In transit', 1],
  ['ML-40858', 'Cedar & Co', 'Nora Williams', 'New York', 'London', 'Air', 'Booked', 3],
  ['ML-40864', 'Vista Foods', 'Thomas Becker', 'Hamburg', 'Paris', 'Road', 'In transit', 1],
  ['ML-40865', 'Orion Auto', 'Noah Davis', 'Tokyo', 'Vancouver', 'Ocean', 'Booked', 15],
  ['ML-40871', 'Kite Apparel', 'Isla Walker', 'Colombo', 'Sydney', 'Ocean', 'In transit', 10],
  ['ML-40873', 'Bellmont Supply', 'Ella Jones', 'London', 'Dubai', 'Air', 'Delayed', 2],
  ['ML-40879', 'Cobalt Parts', 'Anna Mayer', 'Berlin', 'Vienna', 'Rail', 'Customs', 4],
  ['ML-40882', 'Harbor Home', 'Amelia Taylor', 'Shanghai', 'New York', 'Ocean', 'In transit', 18],
  ['ML-40889', 'Sandstone Goods', 'Oliver Smith', 'Dubai', 'Mumbai', 'Ocean', 'In transit', 3],
  ['ML-40892', 'Nova Designs', 'Emma Martin', 'Paris', 'Toronto', 'Air', 'Delivered', -2],
  ['ML-40896', 'Solara Energy', 'Lucas Alves', 'Santos', 'Rotterdam', 'Ocean', 'In transit', 16],
  ['ML-40899', 'Aurora Lighting', 'Mei Lin', 'Singapore', 'Sydney', 'Air', 'Booked', 4],
  ['ML-40902', 'Aspen Mobility', 'Simon Berg', 'Stockholm', 'Oslo', 'Road', 'In transit', 1],
  ['ML-40905', 'Maple Living', 'Amir Khan', 'Vancouver', 'Tokyo', 'Ocean', 'In transit', 17],
]
const requests = [
  [
    3,
    'Delay',
    'Urgent',
    'Delay on Shanghai to Los Angeles shipment',
    'Could you confirm the reason for the delay and our revised arrival date? The receiving team needs an update today.',
  ],
  [
    2,
    'Shipment Status',
    'Normal',
    'ETA confirmation for Hamburg delivery',
    'Can you confirm the estimated arrival at Hamburg so we can arrange unloading?',
  ],
  [
    4,
    'Missing Documents',
    'High',
    'Commercial invoice for customs clearance',
    'Please let us know if the commercial invoice is still needed to release our consignment in Dubai.',
  ],
  [
    5,
    'Quotation Inquiry',
    'Normal',
    'Rate request for Singapore to Rotterdam',
    'Would you send an updated rate for a second 40 ft container on this route?',
  ],
  [
    6,
    'Booking Request',
    'High',
    'Air freight booking to Frankfurt',
    'Can we book another two pallets on this service for next week?',
  ],
  [
    0,
    'Customer Follow-up',
    'Normal',
    'Delivery window in Warsaw',
    'Following up on our request for a delivery slot. Is an afternoon delivery possible?',
  ],
  [
    8,
    'Shipment Status',
    'Normal',
    'Truck location and ETA',
    'Could you share the current status for our driver allocation?',
  ],
  [
    7,
    'Booking Request',
    'High',
    'Confirm uplift to London',
    'Please confirm the booked air freight departure to London.',
  ],
  [
    9,
    'Quotation Inquiry',
    'Normal',
    'Additional container rate',
    'Please share a rate for another container.',
  ],
  [11, 'Delay', 'Urgent', 'Dubai delivery exception', 'Please check why our cargo is delayed.'],
  [
    1,
    'Customer Follow-up',
    'Normal',
    'Proof of delivery',
    'Can you share the signed proof of delivery?',
  ],
  [10, 'Shipment Status', 'Normal', 'Sydney arrival', 'When will this shipment arrive in Sydney?'],
  [12, 'Missing Documents', 'High', 'Waybill copy', 'Can you share a copy of the rail waybill?'],
  [13, 'Shipment Status', 'Normal', 'New York ETA', 'What is the ETA in New York?'],
  [15, 'Customer Follow-up', 'Normal', 'Delivery receipt', 'Please confirm the date of delivery.'],
]
const jobs = [
  ['Confirm revised ETA with carrier', 3, -85, 'Urgent'],
  ['Follow up on customs clearance', 4, -30, 'High'],
  ['Share packing list with consignee', 0, 65, 'Normal'],
  ['Request updated ocean freight rates', 5, 135, 'Normal'],
  ['Verify air cargo documents', 6, 190, 'High'],
  ['Check pickup slot in Berlin', 12, 245, 'Normal'],
  ['Confirm space for additional pallets', 7, 375, 'High'],
  ['Verify terminal release', 11, 1440, 'High'],
  ['Check proof of delivery', 1, 1500, 'Normal'],
  ['Review Tokyo booking', 9, 1640, 'Normal'],
  ['Arrange local delivery', 8, 1690, 'Normal'],
  ['Verify consignee address', 10, 2400, 'Normal'],
]
const at = (minutes) => new Date(Date.now() + minutes * 60000)
const day = (offset) =>
  at(offset * 1440)
    .toISOString()
    .slice(0, 10)
export async function seed(c) {
  const q = async (sql, args) => (await c.query(sql, args)).rows[0]?.id
  const ships = [],
    addresses = []
  for (const [ref, company, name, a, b, mode, status, eta] of routes) {
    const sender =
      name.toLowerCase().replace(' ', '.') +
      '@' +
      company.toLowerCase().replace(/[^a-z]/g, '') +
      '.example'
    const customer = await q('INSERT INTO customers(name,email) VALUES ($1,$2) RETURNING id', [
      company,
      sender,
    ])
    ships.push(
      await q(
        "INSERT INTO shipments(reference,customer_id,origin,destination,mode,status,eta,source) VALUES ($1,$2,$3,$4,$5,$6,$7,'Sample') RETURNING id",
        [ref, customer, a, b, mode, status, day(eta)],
      ),
    )
    addresses.push(sender)
  }
  const log = (event, detail, mins, email, shipment, user) =>
    q(
      'INSERT INTO activity_logs(event,detail,created_at,email_id,shipment_id,user_id) VALUES ($1,$2,$3,$4,$5,$6)',
      [event, detail, at(mins), email, shipment, user],
    )
  for (const [i, [r, cat, priority, subject, request]] of requests.entries()) {
    const [ref, company, name, a, b, mode, status, eta] = routes[r],
      t = -[4, 12, 26, 42, 54, 83, 124, 170, 285, 325, 412, 550, 740, 930, 1130][i]
    const email = await q(
      "INSERT INTO emails(message_id,sender,sender_name,subject,body,received_at,shipment_id,source,read_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'Sample',$8) RETURNING id",
      [
        'sample-' + i,
        addresses[r],
        name,
        subject,
        'Hi team,\n\nRegarding ' +
          ref +
          ' (' +
          a +
          ' to ' +
          b +
          '), ' +
          request +
          '\n\nThanks,\n' +
          name,
        at(t),
        ships[r],
        i >= 12 ? at(t + 1) : null,
      ],
    )
    await q("INSERT INTO email_classifications VALUES ($1,$2,$3,$4,$5,$6,$7,'Sample')", [
      email,
      cat,
      company,
      ref,
      priority,
      'Review the shipment and confirm the next step with ' + name + '.',
      request,
    ])
    await log('Email received', subject, t, email, ships[r])
    if (i < 8) {
      const reply =
        'Hi ' +
        name.split(' ')[0] +
        ',\n\nThanks for reaching out about ' +
        ref +
        '. The ' +
        mode.toLowerCase() +
        ' shipment from ' +
        a +
        ' to ' +
        b +
        ' is currently marked as ' +
        status.toLowerCase() +
        '. The estimated arrival date on file is ' +
        day(eta) +
        '.\n\n' +
        [
          'We will check with the carrier for the cause of the delay and confirm any revised arrival time.',
          'Please allow for terminal clearance before arranging unloading.',
          'We will verify the invoice requirements with our customs team and follow up with you.',
          'We will check the latest rate and availability for the additional container.',
          'Could you confirm the dimensions and gross weight of the two pallets?',
          'We will check the afternoon slot with the driver and confirm availability.',
          'We will check driver allocation with the road team.',
          'We will reconfirm the scheduled departure with the airline.',
        ][i] +
        '\n\nBest regards,\nFreight Operations'
      const draft = await q(
        "INSERT INTO ai_drafts(email_id,body,engine,updated_at) VALUES ($1,$2,'Sample',$3) RETURNING id",
        [email, reply, at(t + 1)],
      )
      await q('INSERT INTO draft_versions(draft_id,version,body,created_at) VALUES ($1,1,$2,$3)', [
        draft,
        reply,
        at(t + 1),
      ])
      await log('Draft prepared', ref + ' · ' + company, t + 1, email, ships[r])
    }
  }
  for (const [i, [title, r, due, p]] of jobs.entries()) {
    const id = await q(
      'INSERT INTO tasks(title,assignee,shipment_id,due_at,priority,created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [title, i % 3 === 2 ? 2 : 1, ships[r], at(due), p, at(-450 - i * 50)],
    )
    if (due < 0) {
      await q('INSERT INTO follow_ups(task_id,created_at) VALUES ($1,$2)', [id, at(due + 2)])
      await log('Follow-up due', title, due + 2, null, ships[r])
    }
  }
}
