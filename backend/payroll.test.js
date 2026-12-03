import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from './app.js';
import { createUser } from './auth.js';
import { testDatabase, disposeTestDatabase } from './test-database.js';
import { calculatePayroll, summarizePayroll } from './payroll-calculation.js';

test('payroll snapshots, automatic calculations, locking and payment history are tenant-scoped and atomic', async () => {
  const db = await testDatabase();
  const password = 'Payroll-test-password-123!';
  const administrator = await createUser(db, { name: 'Admin', email: 'payroll-admin@example.test', password, role: 'admin' }, { companyName: 'Payroll Tenant' });
  const operator = await createUser(db, { name: 'Operator', email: 'payroll-op@example.test', password, role: 'operator' });
  const server = createApp(db, { logging: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let auth;
  async function call(path, method = 'GET', data, session = auth, headers = {}) {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...session, ...headers },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const body = await response.json();
    return { status: response.status, body, session: { Cookie: response.headers.get('set-cookie')?.split(';')[0], 'X-CSRF-Token': body.csrfToken } };
  }
  async function ok(path, method, data, expected = 200, headers) {
    const result = await call('/payroll' + path, method, data, auth, headers);
    assert.equal(result.status, expected, JSON.stringify(result.body));
    return result.body;
  }
  try {
    assert.equal((await call('/payroll/members')).status, 401);
    auth = (await call('/auth/login', 'POST', { email: administrator.email, password })).session;
    const op = (await call('/auth/login', 'POST', { email: operator.email, password })).session;
    assert.equal((await call('/payroll/members', 'GET', undefined, op)).status, 403);
    const tenant = await db.forCompany(administrator.companyId);
    const crmMetadata = await tenant.collection('metadata').findOne({ _id: 'workspace' });
    const crmBefore = (await call('/state')).body;
    const opCompany = await db.collection('users').findOne({ _id: operator.id });
    // Give the operator a session in the same workspace to verify role checks independently of tenancy.
    await db.collection('users').updateOne({ _id: operator.id }, { $set: { companyId: administrator.companyId, companyName: administrator.companyName } });
    const sameTenantOp = (await call('/auth/login', 'POST', { email: opCompany.email, password })).session;
    assert.equal((await call('/payroll/history', 'GET', undefined, sameTenantOp)).status, 403);

    const initialReport = await ok('/dashboard?year=2026');
    assert.equal(initialReport.currency, 'PKR');
    assert.equal(initialReport.months.length, 12);
    assert.equal(initialReport.months[11].salaryPaid, 0);
    assert.equal((await ok('/settings')).multiplier, 1.25);
    assert.equal(await tenant.collection('payrollSettings').countDocuments(), 0);

    const member = {
      name: 'A Developer', email: 'a@example.test', designation: 'Developer', employment: 'Employee',
      arrangement: 'On-site', basicSalary: 1680, joiningDate: '2026-10-01', status: 'Active',
    };
    const a = await ok('/members', 'POST', member, 201);
    const b = await ok('/members', 'POST', { name: 'B Designer', designation: 'Designer', employment: 'Outsourced' }, 201);
    await ok('/members', 'POST', { ...member, name: 'Inactive', email: 'c@example.test', status: 'Inactive' }, 201);
    const future = await ok('/members', 'POST', { ...member, name: 'Future Joiner', email: 'd@example.test', joiningDate: '2027-01-01' }, 201);
    assert.equal((await ok('/members')).currency, 'PKR');
    assert.equal(crmBefore.settings.reportingCurrency, 'USD');
    assert.match(a.employeeId, /^EMP-\d+$/);
    assert.notEqual(a.employeeId, b.employeeId);
    assert.equal(await db.collection('payrollMembers').countDocuments(), 0);
    assert.equal(await tenant.collection('payrollMembers').countDocuments(), 4);
    const generated = { period: '2026-12', expectedHours: 168 };
    const period = '/periods/2026-12';
    const generationStatuses = await Promise.all([
      call('/payroll/periods', 'POST', generated), call('/payroll/periods', 'POST', generated),
    ]);
    assert.deepEqual(generationStatuses.map(result => result.status).sort(), [201, 409]);
    for (const bad of [{ expectedHours: 0 }, { multiplier: 2 }]) {
      assert.equal((await call('/payroll/periods', 'POST', { ...generated, period: '2027-01', ...bad })).status, 422);
    }
    let detail = await ok(period);
    assert.equal(detail.period.summary.members, 2);
    assert.equal(detail.period.currency, 'PKR');
    assert.deepEqual(detail.lines.map(line => line.actualHours), [168, 168]);
    assert.ok(detail.lines.every(line => line.multiplier === 1.25 && !line.calculated));
    assert.equal(detail.period.summary.calculatedCount, 0);
    assert.equal(detail.period.summary.confirmedPayable, 0);
    assert.equal((await call('/payroll' + period + '/finalize', 'POST', { revision: detail.period.revision })).status, 409);
    assert.equal(detail.lines.find(line => line.memberId === future.id).payable, member.basicSalary);
    await ok(`/members/${a.id}`, 'PATCH', { ...member, revision: 0, designation: 'Executive', basicSalary: 5000 }, 200);
    const first = detail.lines.find(line => line.memberId === a.id);
    assert.ok(!detail.lines.some(line => line.memberId === b.id));
    const second = detail.lines.find(line => line.memberId === future.id);
    const firstPath = `${period}/lines/${first.id}`;
    const regular = { revision: 0, actualHours: 168, bonus: 0, commission: 0, reimbursement: 0, subscription: 0, other: 0, manualDeductions: 0 };
    const adjustments = { ...regular, actualHours: 158, bonus: 10, commission: 20, reimbursement: 30,
      subscription: 40, other: 50, manualDeductions: 0, employeeMonthBonus: 10, outstandingAmount: 5,
      advanceDeduction: 10, loanDeduction: 15, otherDeduction: 10, notes: 'Verified' };
    assert.equal((await call('/payroll' + firstPath, 'PATCH', { ...adjustments, actualHours: -1 })).status, 422);
    const changed = await ok(firstPath, 'PATCH', adjustments);
    assert.equal(changed.basicSalary, 1680);
    assert.equal(changed.designation, 'Developer');
    assert.equal(changed.shortDeduction, 100);
    assert.equal(changed.regular, 1580);
    assert.equal(changed.payable, 1710);
    assert.equal(changed.calculated, true);
    const overtime = await ok(`${period}/lines/${second.id}`, 'PATCH', {
      ...regular, actualHours: 176,
    });
    assert.equal(overtime.overtimeHours, 8);
    assert.equal(overtime.overtime, 100);
    assert.equal(overtime.payable, 1780);
    assert.equal((await call('/payroll' + firstPath, 'PATCH', adjustments)).status, 409);
    detail = await ok(period);
    const originalLines = detail.lines;
    assert.equal(detail.period.summary.calculatedCount, 2);
    assert.equal(detail.period.summary.confirmedPayable, 3490);
    const added = await ok('/members', 'POST', { ...member, name: 'Added Later', email: 'late@example.test', joiningDate: '2028-05-10', basicSalary: 2100 }, 201);
    await ok('/members', 'POST', { ...member, name: 'Inactive Later', email: 'inactive-late@example.test', status: 'Inactive' }, 201);
    const syncKey = { 'Idempotency-Key': 'payroll-test-sync-first' };
    const syncPath = period + '/sync';
    const syncs = await Promise.all([ok(syncPath, 'POST', {}, 200, syncKey), ok(syncPath, 'POST', {})]);
    assert.deepEqual(syncs.map(sync => sync.added).sort(), [0, 1]);
    assert.deepEqual(await ok(syncPath, 'POST', {}, 200, syncKey), syncs[0]);
    assert.deepEqual(await ok(syncPath, 'POST', {}), { added: 0 });
    detail = await ok(period);
    assert.deepEqual(detail.lines.filter(line => line.memberId !== added.id), originalLines);
    assert.equal(detail.period.summary.members, 3);
    assert.equal(detail.period.summary.payable, 5590);
    assert.equal(detail.period.summary.calculatedCount, 2);
    assert.equal(detail.period.summary.confirmedPayable, 3490);
    const synchronized = detail.lines.find(line => line.memberId === added.id);
    assert.equal(synchronized.currency, 'PKR');
    assert.equal(synchronized.actualHours, 168);
    assert.equal(synchronized.expectedHours, 168);
    assert.equal(synchronized.multiplier, 1.25);
    assert.equal(synchronized.payable, 2100);
    assert.equal(synchronized.calculated, false);
    assert.equal((await call('/payroll' + period + '/finalize', 'POST', { revision: detail.period.revision })).status, 409);
    for (const line of detail.lines.filter(line => !line.calculated)) await ok(`${period}/lines/${line.id}`, 'PATCH', regular);
    detail = await ok(period);
    assert.equal(detail.period.summary.calculatedCount, 3);
    assert.equal(detail.period.summary.confirmedPayable, 5590);
    const settlement = { revision: changed.revision, date: '2026-12-31', method: 'Bank Transfer' };
    const paid = await Promise.all([
      call('/payroll' + firstPath + '/payment', 'POST', settlement),
      call('/payroll' + firstPath + '/payment', 'POST', settlement),
    ]);
    assert.deepEqual(paid.map(result => result.status).sort(), [201, 409]);
    detail = await ok(period);
    assert.equal(detail.period.summary.paid, 1710);
    assert.equal(detail.period.summary.paidCount, 1);
    const paidLine = detail.lines.find(line => line.id === first.id);
    const periodHours = { revision: detail.period.revision, expectedHours: 176, confirmed: false };
    assert.equal((await call('/payroll' + period + '/hours', 'PATCH', periodHours)).status, 409);
    assert.deepEqual(await ok(period), detail);
    await ok(period + '/hours', 'PATCH', { ...periodHours, confirmed: true });
    detail = await ok(period);
    assert.deepEqual(detail.lines.find(line => line.id === first.id), paidLine);
    assert.ok(detail.lines.filter(line => line.id !== first.id).every(line => line.expectedHours === 176));
    assert.equal((await call('/payroll' + firstPath, 'PATCH', { ...adjustments, revision: paidLine.revision })).status, 409);
    await ok(`/members/${a.id}`, 'DELETE', { revision: 1 });
    assert.ok(!(await ok('/members')).members.some(row => row.id === a.id));
    const history = await ok(`/history?memberId=${a.id}&month=12&year=2026&designation=Developer`);
    assert.equal(history.items[0].basicSalary, 1680);
    assert.equal(history.items[0].paymentStatus, 'Paid');
    assert.equal((await ok('/payments?year=2026&month=12')).items[0].method, 'Bank Transfer');

    const vendor = await ok('/outsourced', 'POST', { memberId: b.id, project: 'Client website', amount: 50000 }, 201);
    assert.equal((await ok('/outsourced?period=2026-12')).pending[0].id, vendor.id);
    const vendorPayment = { method: 'Cash', date: '2027-01-02', revision: vendor.revision };
    await ok(`/outsourced/${vendor.id}/payment`, 'POST', vendorPayment, 201);
    await ok(`/outsourced/${vendor.id}/payment`, 'POST', vendorPayment, 409);
    assert.deepEqual(await ok('/outsourced?period=2026-12'), { pending: [], paid: [] });
    assert.equal((await ok('/outsourced?period=2027-01')).paid[0].payment.amount, 50000);
    const december = (await ok('/dashboard?year=2026')).months[11];
    assert.equal(december.salaryPaid, 1710);
    assert.equal(december.paidCount, 1);
    assert.equal(december.waitingCount, 2);
    assert.equal(december.outsourcedPaid, 0);
    assert.ok(december.outstanding > 0);
    assert.equal((await ok('/dashboard?year=2027')).months[0].outsourcedPaid, 50000);

    const settings = await ok('/settings');
    await ok('/settings', 'PATCH', { ...settings, currency: 'USD' }, 422);
    await ok('/dashboard?year=2026&currency=USD', 'GET', undefined, 422);
    const oldPreferences = { defaultCurrency: 'USD', theme: 'dark' };
    await tenant.collection('payrollSettings').updateOne({ _id: 'workspace' }, { $set: oldPreferences });
    await ok('/settings', 'PATCH', { ...settings, multiplier: 1.5 });
    const next = await ok('/periods', 'POST', { period: '2027-01', expectedHours: 160 }, 201);
    assert.equal(next.multiplier, 1.5);
    assert.equal(next.currency, 'PKR');
    assert.equal((await ok(period)).lines[0].multiplier, 1.25);
    assert.equal((await ok('/settings')).currency, 'PKR');
    assert.equal((await tenant.collection('payrollSettings').findOne({ _id: 'workspace' })).defaultCurrency, 'USD');
    const sampleRecord = { _id: 'old-sample', amount: 42 };
    await tenant.collection('demo_payrollMembers').insertOne(sampleRecord);
    assert.equal((await call('/payroll-demo/sample', 'DELETE', {})).status, 404);
    assert.deepEqual(await tenant.collection('demo_payrollMembers').findOne({ _id: 'old-sample' }), sampleRecord);
    assert.equal((await ok('/outsourced?period=2027-01')).paid[0].id, vendor.id);
    assert.equal(await tenant.collection('payrollAudit').countDocuments({ action: 'payroll.payment.record' }), 1);
    assert.equal(await db.collection('audit').countDocuments({ action: /^payroll\./ }), 0);
    assert.equal(await tenant.collection('idempotency').countDocuments({ key: /^payroll/ }), 0);
    assert.deepEqual(await tenant.collection('metadata').findOne({ _id: 'workspace' }), crmMetadata);
    assert.deepEqual((await call('/state')).body, crmBefore);
    const other = await call('/auth/register', 'POST', { email: 'other-payroll@example.test', password, companyName: 'Other Payroll' }, {});
    assert.equal(other.status, 201);
    assert.equal((await call('/payroll' + period, 'GET', undefined, other.session)).status, 404);
    assert.deepEqual((await call('/payroll/payments', 'GET', undefined, other.session)).body.items, []);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await disposeTestDatabase(db);
  }
});

test('previous payroll labels are corrected without changing any stored amounts', async () => {
  const db = await testDatabase();
  const credentials = { email: 'native-payroll@example.test', password: 'Payroll-test-password-123!' };
  const actor = await createUser(db, { ...credentials, name: 'Administrator', role: 'admin' });
  const server = createApp(db, { logging: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials) });
    assert.equal(login.status, 200);
    const headers = {
      'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0],
      'X-CSRF-Token': (await login.json()).csrfToken,
    };
    async function call(path, method = 'GET', input, status = 200) {
      const response = await fetch(base + '/payroll' + path, { method, headers, ...(input !== undefined && { body: JSON.stringify(input) }) });
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      return result;
    }
    const tenant = await db.forCompany(actor.companyId);
    const crmSettings = await tenant.collection('settings').findOne({ _id: 'app' });
    const previousLabel = crmSettings.reportingCurrency;
    await tenant.collection('metadata').updateOne({ _id: 'workspace' }, { $set: { payrollSequence: 7, payrollCurrency: previousLabel } });
    await tenant.collection('payrollSettings').insertOne({ _id: 'workspace', currency: previousLabel, sequence: 6, version: 2 });
    const crmMetadata = await tenant.collection('metadata').findOne({ _id: 'workspace' });
    const member = {
      _id: 'legacy-member', id: 'legacy-member', employeeId: 'EMP-00007', name: 'Legacy Developer', email: 'member@example.test',
      designation: 'Developer', employment: 'Employee', arrangement: 'Remote', basicSalary: 100000, joiningDate: '2025-01-01',
      status: 'Active', revision: 0, createdAt: '2025-01-01',
    };
    const period = '2025-01';
    const line = {
      _id: 'legacy-line', id: 'legacy-line', period, currency: previousLabel, memberId: member.id, employeeId: member.employeeId,
      name: member.name, designation: member.designation, employment: member.employment, arrangement: member.arrangement,
      basicSalary: 100000, expectedHours: 100, actualHours: 100, multiplier: 1.2, bonus: 125.5, commission: 0, reimbursement: 0,
      subscription: 0, advance: 2.75, additional: [{ title: 'Travel', amount: 12.75, reason: 'Saved receipt' }],
      deductions: [{ title: 'Equipment', amount: 10, reason: 'Saved adjustment' }],
      notes: 'Preserve this note', paid: 25000.25, revision: 1,
    };
    Object.assign(line, calculatePayroll(line));
    const payment = {
      _id: 'legacy-payment', id: 'legacy-payment', lineId: line.id, batchId: 'legacy-batch', memberId: member.id,
      name: member.name, employeeId: member.employeeId, designation: member.designation, period, currency: previousLabel,
      amount: 25000.25, paid: 25000.25, payable: 100125.5, remaining: 75125.25, date: '2025-01-15', createdAt: '2025-01-15',
      method: 'Cash', reference: 'LEGACY-RECEIPT', paymentStatus: 'Partially Paid',
    };
    await tenant.collection('payrollMembers').insertOne(member);
    await tenant.collection('payrollLines').insertOne(line);
    await tenant.collection('payrollPayments').insertOne(payment);
    const savedPeriod = {
      _id: period, id: period, currency: previousLabel, year: 2025, month: 1, status: 'Partially Paid', revision: 2,
      expectedHours: 100, multiplier: 1.2, summary: summarizePayroll([line]),
    };
    await tenant.collection('payrollPeriods').insertOne(savedPeriod);
    const beforeMigration = await call('/dashboard?year=2025');
    assert.equal(beforeMigration.currency, 'PKR');
    assert.equal(beforeMigration.months[0].salaryPaid, payment.amount);
    assert.deepEqual(await tenant.collection('payrollPayments').findOne({ _id: payment._id }), payment);
    const members = await call('/members');
    assert.equal(members.members[0].currency, 'PKR');
    assert.equal(members.members[0].basicSalary, 100000);
    const history = (await call('/payments')).items[0];
    assert.equal(history.currency, 'PKR');
    assert.equal(history.amount, 25000.25);
    assert.equal(history.remaining, 75125.25);
    const detail = await call(`/periods/${period}`);
    assert.deepEqual(detail.period.summary, { ...savedPeriod.summary, calculatedCount: 1, confirmedPayable: line.payable, paidCount: 0 });
    assert.equal(detail.lines[0].calculated, true);
    assert.equal(detail.lines[0].multiplier, 1.2);
    for (const [collection, record] of [['payrollMembers', member], ['payrollPeriods', savedPeriod], ['payrollLines', line], ['payrollPayments', payment]]) {
      assert.deepEqual(await tenant.collection(collection).findOne({ _id: record._id }), { ...record, currency: 'PKR' });
    }
    await call(`/periods/${period}/reopen`, 'POST', { revision: savedPeriod.revision, reason: 'Review prior payroll' });
    const reviewed = await call(`/periods/${period}/lines/${line.id}`, 'PATCH', {
      revision: line.revision, actualHours: 100, bonus: line.bonus, commission: 0, reimbursement: 0, subscription: 0,
      other: 12.75, manualDeductions: 12.75, notes: line.notes,
    });
    assert.equal(reviewed.payable, line.payable);
    assert.equal(reviewed.paid, line.paid);
    assert.deepEqual(reviewed.additional, line.additional);
    assert.deepEqual(reviewed.deductions, line.deductions);
    assert.equal(reviewed.advance, line.advance);
    await call('/configuration/convert', 'POST', {}, 404);
    assert.deepEqual(await tenant.collection('settings').findOne({ _id: 'app' }), crmSettings);
    assert.deepEqual(await tenant.collection('metadata').findOne({ _id: 'workspace' }), crmMetadata);
    assert.equal((await tenant.collection('payrollSettings').findOne({ _id: 'workspace' })).currency, undefined);
    const { _id, id, employeeId, revision, createdAt, ...fields } = member;
    const next = await call('/members', 'POST', { ...fields, name: 'New member', basicSalary: 100000, email: 'new@example.test' }, 201);
    assert.equal(next.employeeId, 'EMP-00008');
    assert.equal(next.basicSalary, 100000);
    assert.equal(next.currency, 'PKR');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await disposeTestDatabase(db);
  }
});
