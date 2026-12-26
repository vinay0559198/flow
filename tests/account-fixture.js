// Used only in the network-isolated Docker test started by auto-status.js.
{
  assert.equal(process.env.PGDATABASE, 'postgres')
  assert.equal(process.env.PGHOST, '127.0.0.1')
  const { ownerCode } = await import('./server/accounts.js')
  await import('./server/index.js')
  async function call(path, body, cookie = '', expected = 200) {
    const base = 'http://127.0.0.1:4337'
    const r = await fetch(base + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: {
        Origin: base,
        Cookie: cookie,
        'Content-Type': 'application/json',
        'X-Workspace': 'sample',
      },
    })
    const data = await r.json()
    assert.equal(r.status, expected, path + ' returned ' + r.status + ' ' + (data.error || ''))
    return { ...data, cookie: r.headers.get('set-cookie')?.split(';')[0] }
  }
  const owner = {
    login: 'linda',
    name: 'Linda Example',
    kind: 'setup',
    password: randomUUID(),
    code: (await ownerCode(true)).code,
  }
  assert.equal((await call('access')).setup, true)
  await call('team/invite', { label: 'Test' }, '', 401)
  await call('access', { ...owner, code: '00000-00000-00000-00000' }, '', 400)
  await call('access', { ...owner, password: '123' }, '', 400)
  const first = (await call('access', owner)).cookie
  assert.equal((await call('access')).setup, false)
  assert.equal(await ownerCode(true), null)
  await call('access', owner, '', 400)
  const create = () => call('team/invite', { label: 'Employee' }, first)
  const invite = await create()
  const member = {
    kind: 'invite',
    name: 'Sam Test',
    login: 'sam',
    password: randomUUID(),
    code: invite.code,
  }
  const team = await call('team', null, first)
  assert(!JSON.stringify(team).includes(invite.code))
  assert(!JSON.stringify(team).includes('password_hash'))
  await call('access', { ...member, role: 'Manager' }, '', 400)
  await call('access', { ...member, login: owner.login }, '', 409)
  const employee = (await call('access', member)).cookie
  await call('access', member, '', 400)
  await call('team/invite', { label: 'Another' }, employee, 403)
  await call('team', null, employee, 403)
  const user = (await call('dashboard', null, employee)).me
  assert.equal(user.role, 'Operator')
  assert(user.id > 1)
  const revoked = await create()
  await call('team/revoke', { id: revoked.id }, first)
  await call('access', { ...member, login: 'other', code: revoked.code }, '', 400)
  const old = await create()
  await live.query("UPDATE access_codes SET expires=now()-interval '1 second' WHERE id=$1", [old.id])
  await call('access', { ...member, login: 'older', code: old.code }, '', 400)
  await call('team/reset', { id: 1 }, first, 400)
  const { code } = await call('team/reset', { id: user.id }, first)
  const fresh = { kind: 'reset', login: 'sam', password: randomUUID(), code }
  await call('access', { ...fresh, login: owner.login }, '', 400)
  const signed = (await call('access', fresh)).cookie
  await call('dashboard', null, employee, 401)
  await call('access', fresh, '', 400)
  const next = { login: 'sam', password: randomUUID() }
  await call('account/password', { current: 'incorrect', password: next.password }, signed, 400)
  await call('account/password', { current: fresh.password, password: next.password }, signed)
  await call('dashboard', null, signed, 401)
  await init()
  await call('login', { login: 'sam', password: fresh.password }, '', 401)
  const again = await call('login', next)
  assert(again.cookie)
  const accounts = await one(
    live,
    `SELECT count(*)::int n FROM users u JOIN sandbox.users s
    ON (s.id,s.name,s.login,s.password_hash,s.role)=(u.id,u.name,u.login,u.password_hash,u.role)`,
  )
  assert.equal(accounts.n, 2)
  const restore = await ownerCode()
  assert.equal(restore.kind, 'reset')
  const restored = await call('access', {
    kind: 'reset',
    login: restore.login,
    password: randomUUID(),
    code: restore.code,
  })
  assert.equal((await call('team', null, restored.cookie)).members.length, 2)
  await call('team', null, first, 401)
  console.log(
    'PASS · First account, employee invites, roles, used, expired and revoked codes, resets, session invalidation, two workspaces and restart.',
  )
}
