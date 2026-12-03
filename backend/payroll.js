import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { assertSession, digest, emailSchema, roleRequired } from './auth.js';
import { publicRecord } from './database.js';
import { businessDate } from './dates.js';
import { date, id, money, optionalText, positiveMoney, requireThat, text } from './validation.js';
import { calculatePayroll, cents, finalizedPeriodStatus, linePaymentStatus, summarizePayroll } from './payroll-calculation.js';
import { ensurePayrollStorage, payrollCurrency, payrollTransaction, updatePayrollSettings } from './payroll-storage.js';

const designation = z.enum(['Developer', 'Business Development (BD)', 'Executive', 'Designer', 'Quality Assurance (QA)', 'Project Manager', 'QA & Tester', 'Administration']);
const employment = z.enum(['Employee', 'Outsourced']);
const arrangement = z.enum(['On-site', 'Remote']);
const memberInput = z.object({
  name: text, email: emailSchema.optional(), designation, employment, arrangement: arrangement.optional(), basicSalary: money.optional(),
  joiningDate: date.optional(), useDefaultCurrency: z.boolean().optional(), status: z.enum(['Active', 'Inactive']).optional(),
}).strict();
const revision = z.number().int().nonnegative();
const expectedHours = z.number().min(0.01).max(744);
const eligible = { status: 'Active', employment: 'Employee' };
const overtimeMultiplier = 1.25;
const periodKey = z.string().regex(/^[2-9]\d{3}-(0[1-9]|1[0-2])$/);
const year = z.coerce.number().int().min(2000).max(9999);
const month = z.coerce.number().int().min(1).max(12);
const generationInput = z.object({ period: periodKey, expectedHours }).strict();
const lineInput = z.object({
  revision, actualHours: z.number().min(0).max(744), bonus: money, commission: money.optional(),
  reimbursement: money.optional(), subscription: money, other: money, manualDeductions: money.optional(), notes: optionalText,
  employeeMonthBonus: money.optional(), outstandingAmount: money.optional(), advanceDeduction: money.optional(),
  loanDeduction: money.optional(), otherDeduction: money.optional(),
}).strict();
const paymentInput = z.object({
  revision, lineId: id.optional(), amount: positiveMoney.optional(), date, method: text,
  reference: text, notes: optionalText,
}).strict().refine(input => Boolean(input.lineId) === (input.amount !== undefined), 'Provide an amount for an individual payment');
const salaryPaymentInput = z.object({ revision, date, method: z.enum(['Cash', 'Bank Transfer']) }).strict();
const settingsInput = z.object({
  companyName: text, logo: z.string().max(700000).regex(/^(?:data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2})?$/),
  currency: z.literal(payrollCurrency).optional(), multiplier: z.number().min(1).max(10),
}).strict();
const settingsFor = async (db, req, session) => {
  const row = await db.collection('payrollSettings').findOne({ _id: 'workspace' }, { session });
  return { companyName: row?.companyName || req.user.companyName, logo: row?.logo || '', currency: payrollCurrency,
    multiplier: row?.multiplier ?? overtimeMultiplier };
};
const outsourcedInput = z.object({ memberId: id, project: text, amount: positiveMoney, notes: optionalText }).strict();
const actionInput = z.object({ revision }).strict();
const historyQuery = z.object({
  year: year.optional(), month: month.optional(), memberId: id.optional(), designation: designation.optional(),
  offset: z.coerce.number().int().nonnegative().default(0),
}).strict();
const asPublic = docs => docs.map(publicRecord);
const get = async (db, collection, key, session) => {
  const record = await db.collection(collection).findOne({ _id: key }, { session });
  requireThat(record, 'Payroll record not found', 404);
  return record;
};
const checkRevision = (row, version) => requireThat(row.revision === version, 'This record has changed. Reload and try again.', 409);
const getLines = (db, period, session) => db.collection('payrollLines').find({ period }, { session }).sort({ name: 1, id: 1 }).toArray();
const getPeriod = (db, req, session) => get(db, 'payrollPeriods', periodKey.parse(req.params.period), session);
const requireDraft = row => requireThat(row.status === 'Draft', 'Reopen this payroll before editing', 409);
const readPayroll = (db, callback) => payrollTransaction(db, callback, { readOnly: true });
// Saved edits and previously finalized periods predate the explicit confirmation flag.
const wasCalculated = (line, period) => line.calculated ??
  (line.revision > 0 || period.status !== 'Draft' || period.finalizedAt === null);
const paymentStatus = line => linePaymentStatus(line.payable, line.paid, line.salarySettled);
const isPaid = line => paymentStatus(line) === 'Paid';

function summarizePeriod(lines, period, summary = summarizePayroll(lines)) {
  const confirmed = lines.filter(line => wasCalculated(line, period));
  const confirmedPayable = confirmed.reduce((sum, line) => sum + cents(line.payable), 0) / 100;
  return { ...summary, calculatedCount: confirmed.length, confirmedPayable, paidCount: lines.filter(isPaid).length };
}

const adjustmentEntries = (amount, title) => amount ? [{ title, amount }] : [];
async function revisePeriod(db, row, session, updates) {
  await db.collection('payrollPeriods').updateOne({ _id: row._id }, { $set: updates, $inc: { revision: 1 } }, { session });
}
async function recordPayments({ db, session, period, lines, targets, input, batchId, now, settleInFull = false }) {
  const batches = db.collection('payrollPaymentBatches');
  requireThat(!await batches.findOne({ _id: batchId }, { session }), 'This payment has already been recorded', 409);
  const payments = targets.map(line => {
    const remaining = cents(line.payable) - cents(line.paid);
    const amount = input.amount === undefined ? remaining : cents(input.amount);
    requireThat(!isPaid(line), 'Salary has already been paid', 409);
    requireThat((settleInFull ? amount >= 0 : amount > 0) && amount <= remaining, 'Amount cannot exceed the outstanding salary');
    line.paid = (cents(line.paid) + amount) / 100;
    line.salarySettled = amount === remaining;
    const paymentId = randomUUID();
    return {
      _id: paymentId, id: paymentId, batchId, period: period.id, lineId: line.id, memberId: line.memberId,
      name: line.name, employeeId: line.employeeId, designation: line.designation, employment: line.employment, currency: line.currency ?? payrollCurrency,
      payable: line.payable, amount: amount / 100, paid: line.paid, remaining: (remaining - amount) / 100,
      date: input.date, method: input.method, reference: input.reference, notes: input.notes || '', createdAt: now,
      paymentStatus: paymentStatus(line),
    };
  });
  await batches.insertOne({ _id: batchId, period: period.id, reference: input.reference }, { session });
  await db.collection('payrollPayments').insertMany(payments, { session });
  await db.collection('payrollLines').bulkWrite(targets.map(line => ({
    updateOne: { filter: { _id: line._id }, update: { $set: { paid: line.paid, salarySettled: line.salarySettled }, $inc: { revision: 1 } } },
  })), { session });
  const summary = summarizePeriod(lines, period);
  const status = period.status === 'Draft' ? 'Draft' : finalizedPeriodStatus(summary, lines.some(line => !isPaid(line)));
  await revisePeriod(db, period, session, { summary, status });
  const total = payments.reduce((sum, payment) => sum + cents(payment.amount), 0) / 100;
  return { referenceId: batchId, period: period.id,
    details: { reference: input.reference, method: input.method, date: input.date, total, count: payments.length },
    result: { status, total } };
}
function validateAmounts(calculation, paid) {
  requireThat(Number.isFinite(calculation.hourlyRate) && Object.values(calculation).every(Number.isFinite)
    && cents(calculation.overtime) <= 1e14 && cents(calculation.payable) <= 1e14, 'Calculated salary is outside the supported range');
  requireThat(cents(calculation.payable) >= cents(paid), 'Payable salary must cover deductions and any payments already recorded');
}

function createLine(member, period, { expectedHours, multiplier, currency }) {
  const { name, designation, employeeId, arrangement, employment, basicSalary } = member;
  const row = {
    id: randomUUID(), period, currency, memberId: member.id, name, employeeId, designation, arrangement, employment,
    basicSalary, expectedHours, actualHours: expectedHours, multiplier, calculated: false,
    bonus: 0, commission: 0, reimbursement: 0, subscription: 0, advance: 0, additional: [], deductions: [], notes: '',
  };
  const calculated = calculatePayroll(row);
  validateAmounts(calculated, 0);
  return { _id: row.id, ...row, ...calculated, revision: 0, paid: 0 };
}

export function payrollRouter(controlDb) {
  const router = Router();
  router.use(roleRequired('admin'));

  // Read-only entry pages can load before a workspace needs payroll indexes or initialization.
  router.get('/settings', async (req, res) => res.json(await settingsFor(req.dataDb, req)));

  router.get('/dashboard', async (req, res) => {
    const filters = z.object({ year, currency: z.literal(payrollCurrency).optional() }).strict().parse(req.query);
    const db = req.dataDb;
    res.json(await readPayroll(db, async session => {
      const currency = payrollCurrency;
      const storage = await db.collection('payrollSettings').findOne({ _id: 'workspace' }, {
        session, projection: { nativePkr: 1 },
      });
      // Before the existing migration, legacy salaries used PKR amounts with a CRM currency label.
      const denomination = storage?.nativePkr ? { currency } : {};
      const start = `${filters.year}-01`;
      const end = `${filters.year}-12`;
      const prev = `${filters.year - 1}-12`;
      const periods = await db.collection('payrollPeriods').find({ _id: { $gte: start, $lte: end } }, { session }).toArray();
      const lines = await db.collection('payrollLines').find({ period: { $gte: start, $lte: end }, ...denomination }, { session }).toArray();
      const transactions = await db.collection('payrollPayments').find({ date: { $gte: prev + '-01', $lte: end + '-31' }, ...denomination }, { session }).toArray();
      const outsourced = await db.collection('payrollOutsourced').find({
        currency, 'payment.date': { $gte: prev + '-01', $lte: end + '-31' },
      }, { session }).toArray();
      const workforce = await db.collection('payrollMembers').find({ status: 'Active' }, { session, projection: { designation: 1, employment: 1 } }).toArray();
      const legacyIds = [...new Set(transactions.filter(row => !row.employment).map(row => row.lineId))];
      const legacyLines = legacyIds.length ? await db.collection('payrollLines').find({ _id: { $in: legacyIds } }, {
        session, projection: { employment: 1 },
      }).toArray() : [];
      const historicalEmployment = new Map(legacyLines.map(row => [row._id, row.employment]));
      const cash = new Map();
      function add(date, field, amount) {
        const key = date.slice(0, 7);
        if (!cash.has(key)) cash.set(key, { salaryPaid: 0, outsourcedPaid: 0 });
        cash.get(key)[field] += cents(amount);
      }
      for (const row of transactions) {
        const employment = row.employment ?? historicalEmployment.get(row.lineId);
        add(row.date, employment === 'Outsourced' ? 'outsourcedPaid' : 'salaryPaid', row.amount);
      }
      for (const row of outsourced) add(row.payment.date, 'outsourcedPaid', row.payment.amount);
      const byMonth = key => ({
        salaryPaid: (cash.get(key)?.salaryPaid ?? 0) / 100,
        outsourcedPaid: (cash.get(key)?.outsourcedPaid ?? 0) / 100,
      });
      return {
        currency, previousDecember: byMonth(prev), workforce,
        months: Array.from({ length: 12 }, (_, i) => {
          const key = `${filters.year}-${String(i + 1).padStart(2, '0')}`;
          const period = periods.find(row => row.id === key);
          const roster = lines.filter(row => row.period === key && row.employment === 'Employee');
          const confirmed = roster.filter(row => wasCalculated(row, period ?? { status: 'Draft' }));
          const summary = summarizePayroll(confirmed);
          const paidCount = roster.filter(isPaid).length;
          return { ...byMonth(key), ...summary, paidCount, waitingCount: roster.length - paidCount,
            bonuses: summary.bonus + confirmed.reduce((sum, row) => sum + cents(row.employeeMonthBonus ?? 0), 0) / 100,
            extra: summary.other + summary.commission + confirmed.reduce((sum, row) => sum + cents(row.outstandingAmount ?? 0), 0) / 100 };
        }),
      };
    }));
  });

  router.use(async (req, res, next) => {
    await ensurePayrollStorage(req.dataDb);
    next();
  });

  function write(action, handler, status = 200) {
    return async (req, res) => {
      const db = req.dataDb;
      const clientKey = req.headers['idempotency-key'];
      const key = clientKey && z.string().min(8).max(180).parse(clientKey);
      const fingerprint = digest(JSON.stringify([req.method, req.path, req.body]));
      const data = await payrollTransaction(db, async session => {
        const actor = await assertSession(controlDb, req, session, ['admin']);
        const keys = db.collection('payrollRequests');
        const prior = key && await keys.findOne({ userId: actor.id, key, expiresAt: { $gt: new Date() } }, { session });
        if (prior) {
          requireThat(prior.fingerprint === fingerprint, 'Idempotency key already used', 409);
          return prior.data;
        }
        const now = new Date().toISOString();
        const { referenceId, period, details, result } = await handler(db, session, req, now);
        const auditId = randomUUID();
        await db.collection('payrollAudit').insertOne({
          _id: auditId, id: auditId, action, userId: actor.id, actor: actor.name, referenceId, period, details, createdAt: now,
        }, { session });
        if (key) await keys.replaceOne({ userId: actor.id, key }, {
          userId: actor.id, key, fingerprint, data: result, expiresAt: new Date(Date.now() + 86400000),
        }, { session, upsert: true });
        return result;
      });
      res.status(status).json(data);
    };
  }

  router.patch('/settings', write('payroll.settings.update', async (db, session, req) => {
    const { currency, ...input } = settingsInput.parse(req.body);
    await updatePayrollSettings(db, session, { $set: input });
    return { result: { ...input, currency: payrollCurrency } };
  }));

  router.get('/members', async (req, res) => {
    const db = req.dataDb;
    res.json(await readPayroll(db, async session => ({
      currency: payrollCurrency,
      members: asPublic(await db.collection('payrollMembers').find({ removedAt: { $exists: false } }, { session }).sort({ name: 1 }).toArray()),
    })));
  });
  router.post('/members', write('payroll.member.create', async (db, session, req, now) => {
    const input = memberInput.parse(req.body);
    requireThat(input.employment === 'Outsourced' || input.basicSalary !== undefined, 'Enter a basic monthly salary');
    const newId = randomUUID();
    const counter = await updatePayrollSettings(db, session, { $inc: { sequence: 1 } });
    const { useDefaultCurrency, ...fields } = input;
    const row = { status: 'Active', ...fields, basicSalary: input.basicSalary ?? 0, currency: payrollCurrency, id: newId, employeeId: `EMP-${String(counter.sequence).padStart(5, '0')}`, revision: 0, createdAt: now };
    await db.collection('payrollMembers').insertOne({ _id: newId, ...row }, { session });
    return { referenceId: newId, details: row, result: row };
  }, 201));
  router.patch('/members/:id', write('payroll.member.update', async (db, session, req) => {
    const { revision: version, useDefaultCurrency, ...input } = memberInput.extend({ revision }).parse(req.body);
    const previous = await get(db, 'payrollMembers', id.parse(req.params.id), session);
    checkRevision(previous, version);
    requireThat(!previous.removedAt, 'Team member not found', 404);
    requireThat(input.employment === 'Outsourced' || input.basicSalary !== undefined, 'Enter a basic monthly salary');
    const next = { ...publicRecord(previous), ...input, basicSalary: input.basicSalary ?? 0,
      currency: useDefaultCurrency || input.employment !== previous.employment
        ? payrollCurrency : previous.currency, revision: version + 1 };
    await db.collection('payrollMembers').replaceOne({ _id: previous._id }, { _id: previous._id, ...next }, { session });
    return { referenceId: previous.id, details: { before: publicRecord(previous), after: next }, result: next };
  }));

  router.delete('/members/:id', write('payroll.member.remove', async (db, session, req, now) => {
    const { revision } = actionInput.parse(req.body);
    const member = await get(db, 'payrollMembers', id.parse(req.params.id), session);
    checkRevision(member, revision);
    await db.collection('payrollMembers').updateOne({ _id: member._id },
      { $set: { status: 'Inactive', removedAt: now }, $inc: { revision: 1 } }, { session });
    return { referenceId: member.id, result: { success: true } };
  }));

  router.get('/outsourced', async (req, res) => {
    const { period } = z.object({ period: periodKey }).strict().parse(req.query);
    const db = req.dataDb;
    res.json(await readPayroll(db, async session => {
      const records = db.collection('payrollOutsourced');
      const pending = await records.find({ payment: null }, { session }).sort({ createdAt: -1 }).toArray();
      const paid = await records.find({ 'payment.date': { $gte: period + '-01', $lte: period + '-31' } }, { session }).sort({ 'payment.date': -1 }).toArray();
      return { pending: asPublic(pending), paid: asPublic(paid) };
    }));
  });
  router.post('/outsourced', write('payroll.outsourced.create', async (db, session, req, now) => {
    const { memberId, ...input } = outsourcedInput.parse(req.body);
    const member = await get(db, 'payrollMembers', memberId, session);
    requireThat(member.employment === 'Outsourced' && member.status === 'Active', 'Select an active outsourced resource');
    const id = randomUUID();
    const record = { ...input, _id: id, id, memberId, name: member.name, currency: payrollCurrency, payment: null, revision: 0, createdAt: now };
    await db.collection('payrollOutsourced').insertOne(record, { session });
    return { referenceId: id, result: publicRecord(record) };
  }, 201));
  router.post('/outsourced/:id/payment', write('payroll.outsourced.payment', async (db, session, req, now) => {
    const { revision, ...input } = salaryPaymentInput.parse(req.body);
    const row = await get(db, 'payrollOutsourced', id.parse(req.params.id), session);
    requireThat(!row.payment, 'Payment has already been recorded', 409);
    checkRevision(row, revision);
    const payment = { ...input, amount: row.amount, recordedAt: now };
    await db.collection('payrollOutsourced').updateOne({ _id: row._id }, { $set: { payment }, $inc: { revision: 1 } }, { session });
    return { referenceId: row.id, period: input.date.slice(0, 7), result: payment };
  }, 201));

  router.get('/periods', async (req, res) => {
    const db = req.dataDb;
    const filters = z.object({ year }).strict().parse(req.query);
    const currentId = businessDate().slice(0, 7);
    res.json(await readPayroll(db, async session => {
      const periods = await db.collection('payrollPeriods').find({ $or: [filters, { _id: currentId }] }, { session }).sort({ month: 1 }).toArray();
      if (periods.length) {
        const ids = periods.map(period => period.id);
        const lines = await db.collection('payrollLines').find({ period: { $in: ids } }, {
          session, projection: { period: 1, calculated: 1, revision: 1, payable: 1, paid: 1, salarySettled: 1 },
        }).toArray();
        const groups = new Map(ids.map(id => [id, []]));
        for (const line of lines) groups.get(line.period).push(line);
        for (const period of periods) period.summary = summarizePeriod(groups.get(period.id), period, period.summary);
      }
      return {
        currency: payrollCurrency,
        periods: asPublic(periods.filter(period => period.year === filters.year)),
        current: publicRecord(periods.find(period => period.id === currentId)),
      };
    }));
  });
  router.post('/periods', write('payroll.period.generate', async (db, session, req, now) => {
    const input = generationInput.parse(req.body);
    const { period } = input;
    requireThat(!await db.collection('payrollPeriods').findOne({ _id: period }, { session }), 'Payroll already exists for this month', 409);
    const members = await db.collection('payrollMembers').find(eligible, { session }).toArray();
    requireThat(members.length, 'Add an in-house employee to generate payroll');
    const { multiplier, currency } = await settingsFor(db, req, session);
    requireThat(members.every(member => member.currency === currency), 'Enter replacement PKR salaries for in-house employees with older currency settings');
    const lines = members.map(member => createLine(member, period, { ...input, multiplier, currency }));
    const record = {
      ...input, id: period, year: Number(period.slice(0, 4)), month: Number(period.slice(5)), currency, multiplier,
      status: 'Draft', revision: 0, summary: summarizePeriod(lines, { status: 'Draft' }), createdAt: now,
    };
    await db.collection('payrollPeriods').insertOne({ _id: period, ...record }, { session });
    await db.collection('payrollLines').insertMany(lines, { session });
    return { referenceId: period, period, details: { ...input, members: lines.length }, result: record };
  }, 201));
  router.post('/periods/:period/sync', write('payroll.period.sync', async (db, session, req) => {
    const period = await getPeriod(db, req, session);
    const existing = await getLines(db, period.id, session);
    const members = await db.collection('payrollMembers').find({
      ...eligible, _id: { $nin: existing.map(line => line.memberId) },
    }, { session }).toArray();
    requireThat(members.every(member => member.currency === period.currency), 'New employees must have a basic salary in the currency of this payroll period');
    const added = members.map(member => createLine(member, period.id, period));
    if (added.length) {
      await db.collection('payrollLines').insertMany(added, { session });
      await revisePeriod(db, period, session, { summary: summarizePeriod([...existing, ...added], period) });
    }
    return { referenceId: period.id, period: period.id, details: { added: added.length }, result: { added: added.length } };
  }));
  router.patch('/periods/:period/hours', write('payroll.period.hours', async (db, session, req) => {
    const input = actionInput.extend({ expectedHours, confirmed: z.boolean() }).parse(req.body);
    const period = await getPeriod(db, req, session);
    checkRevision(period, input.revision);
    const lines = await getLines(db, period.id, session);
    const changes = lines.filter(line => !isPaid(line) && line.expectedHours !== input.expectedHours);
    for (const line of changes) {
      const calculated = wasCalculated(line, period);
      const next = { ...line, calculated, expectedHours: input.expectedHours, revision: line.revision + 1 };
      if (!calculated) next.actualHours = input.expectedHours;
      const values = calculatePayroll(next);
      const amountsChanged = ['hourlyRate', 'regular', 'overtime', 'shortDeduction', 'payable'].some(field => values[field] !== line[field]);
      requireThat(!calculated || input.confirmed || !amountsChanged,
        'Confirm the change to recalculate unpaid salaries', 409);
      validateAmounts(values, line.paid);
      Object.assign(line, next, values);
      await db.collection('payrollLines').replaceOne({ _id: line._id }, line, { session });
    }
    await revisePeriod(db, period, session, { expectedHours: input.expectedHours, summary: summarizePeriod(lines, period) });
    return { referenceId: period.id, period: period.id, result: { updated: changes.length } };
  }));
  router.get('/periods/:period', async (req, res) => {
    const db = req.dataDb;
    res.json(await readPayroll(db, async session => {
      const row = await getPeriod(db, req, session);
      const stored = await getLines(db, row.id, session);
      const lines = stored.map(line => ({
        ...publicRecord(line), calculated: wasCalculated(line, row),
        paymentStatus: paymentStatus(line),
      }));
      const audit = await db.collection('payrollAudit').find({ period: row.id }, { session, projection: { 'details.before': 0, 'details.after': 0 } }).sort({ createdAt: -1, _id: -1 }).limit(50).toArray();
      return { period: { ...publicRecord(row), summary: summarizePeriod(stored, row, row.summary) }, lines, audit: asPublic(audit) };
    }));
  });
  router.patch('/periods/:period/lines/:id', write('payroll.line.update', async (db, session, req) => {
    const { revision: version, other, manualDeductions, ...input } = lineInput.parse(req.body);
    const period = await getPeriod(db, req, session);
    const before = await get(db, 'payrollLines', id.parse(req.params.id), session);
    requireThat(before.period === period.id, 'Payroll record not found', 404);
    requireThat(!isPaid(before), 'Paid salaries are locked', 409);
    checkRevision(before, version);
    const next = { ...before, ...input, calculated: true, revision: version + 1 };
    if (cents(other) !== cents(before.other)) next.additional = adjustmentEntries(other, 'Other additional payments');
    if (manualDeductions !== undefined && cents(manualDeductions) !== cents(before.manualDeductions - (before.advanceDeduction ?? 0) - (before.loanDeduction ?? 0) - (before.otherDeduction ?? 0))) {
      next.advance = 0;
      next.deductions = adjustmentEntries(manualDeductions, 'Manual deductions');
    }
    const calculated = calculatePayroll(next);
    validateAmounts(calculated, next.paid);
    Object.assign(next, calculated);
    await db.collection('payrollLines').replaceOne({ _id: before._id }, next, { session });
    await revisePeriod(db, period, session, { summary: summarizePeriod(await getLines(db, period.id, session), period) });
    return { referenceId: next.id, period: period.id, details: { before: publicRecord(before), after: publicRecord(next) }, result: publicRecord(next) };
  }));
  router.post('/periods/:period/draft', write('payroll.period.saveDraft', async (db, session, req, now) => {
    const input = actionInput.parse(req.body);
    const row = await getPeriod(db, req, session);
    requireDraft(row);
    checkRevision(row, input.revision);
    await revisePeriod(db, row, session, { draftSavedAt: now });
    return { referenceId: row.id, period: row.id, result: { success: true } };
  }));
  router.post('/periods/:period/finalize', write('payroll.period.finalize', async (db, session, req, now) => {
    const input = actionInput.parse(req.body);
    const row = await getPeriod(db, req, session);
    requireDraft(row);
    checkRevision(row, input.revision);
    const lines = await getLines(db, row.id, session);
    const summary = summarizePeriod(lines, row);
    requireThat(summary.calculatedCount === summary.members, 'Calculate payroll for every member before finalizing', 409);
    const status = finalizedPeriodStatus(summary, lines.some(line => !isPaid(line)));
    await revisePeriod(db, row, session, { summary, status, finalizedAt: now });
    return { referenceId: row.id, period: row.id, details: { payable: row.summary.payable, status }, result: { status } };
  }));
  router.get('/periods/:period/lines/:id/payments', async (req, res) => {
    const db = req.dataDb;
    res.json(await readPayroll(db, async session => {
      const period = await getPeriod(db, req, session);
      const line = await get(db, 'payrollLines', id.parse(req.params.id), session);
      requireThat(line.period === period.id, 'Payroll record not found', 404);
      return asPublic(await db.collection('payrollPayments').find({ period: period.id, lineId: line.id }, { session })
        .sort({ date: -1, createdAt: -1, id: 1 }).toArray());
    }));
  });
  router.post('/periods/:period/lines/:id/payment', write('payroll.payment.record', async (db, session, req, now) => {
    const input = salaryPaymentInput.parse(req.body);
    const period = await getPeriod(db, req, session);
    const lineId = id.parse(req.params.id);
    const lines = await getLines(db, period.id, session);
    const line = lines.find(item => item.id === lineId);
    requireThat(line, 'Payroll record not found', 404);
    requireThat(wasCalculated(line, period), 'Calculate and save this salary before recording payment', 409);
    requireThat(!isPaid(line), 'Salary has already been paid', 409);
    checkRevision(line, input.revision);
    return recordPayments({ db, session, period, lines, targets: [line],
      input: { ...input, reference: `SAL-${line.id}` }, batchId: digest(`salary:${line.id}`), now, settleInFull: true });
  }, 201));
  router.post('/periods/:period/reopen', write('payroll.period.reopen', async (db, session, req) => {
    const { reason, revision: version } = actionInput.extend({ reason: text }).parse(req.body);
    const row = await getPeriod(db, req, session);
    requireThat(row.status !== 'Draft', 'Payroll is already a draft', 409);
    checkRevision(row, version);
    await revisePeriod(db, row, session, { status: 'Draft', finalizedAt: null });
    return { referenceId: row.id, period: row.id, details: { reason, previousStatus: row.status }, result: { status: 'Draft' } };
  }));
  router.post('/periods/:period/payments', write('payroll.payment.record', async (db, session, req, now) => {
    const input = paymentInput.parse(req.body);
    const row = await getPeriod(db, req, session);
    requireThat(row.status !== 'Draft', 'Finalize payroll before recording payments', 409);
    const batchId = digest(input.reference.normalize('NFKC').toLowerCase());
    checkRevision(row, input.revision);
    const lines = await getLines(db, row.id, session);
    const targets = input.lineId ? lines.filter(line => line.id === input.lineId) : lines.filter(line => cents(line.payable) > cents(line.paid));
    requireThat(!input.lineId || targets.length, 'Payroll record not found', 404);
    requireThat(targets.length, 'No outstanding amounts to pay', 409);
    requireThat(targets.every(line => wasCalculated(line, row)), 'Confirm each salary before recording payment', 409);
    return recordPayments({ db, session, period: row, lines, targets, input, batchId, now });
  }, 201));

  for (const [path, collection] of [['/history', 'payrollLines'], ['/payments', 'payrollPayments']]) {
    router.get(path, async (req, res) => {
      const input = historyQuery.parse(req.query);
      const filter = {};
      if (input.year && input.month) filter.period = `${input.year}-${String(input.month).padStart(2, '0')}`;
      else if (input.year) filter.period = { $gte: `${input.year}-01`, $lte: `${input.year}-12` };
      else if (input.month) filter.period = { $regex: `-${String(input.month).padStart(2, '0')}$` };
      if (input.memberId) filter.memberId = input.memberId;
      if (input.designation) filter.designation = input.designation;
      const db = req.dataDb;
      res.json(await readPayroll(db, async session => {
        const records = db.collection(collection);
        const sort = collection === 'payrollPayments' ? { date: -1, createdAt: -1, id: 1 } : { period: -1, name: 1, id: 1 };
        const docs = await records.find(filter, { session }).sort(sort).skip(input.offset).limit(51).toArray();
        const items = asPublic(docs.slice(0, 50));
        if (collection === 'payrollLines') {
          const periods = await db.collection('payrollPeriods').find({ _id: { $in: [...new Set(items.map(line => line.period))] } }, { session }).toArray();
          const byId = new Map(periods.map(period => [period.id, period]));
          for (const line of items) {
            const period = byId.get(line.period) ?? { status: 'Draft' };
            line.periodStatus = period.status;
            line.calculated = wasCalculated(line, period);
            line.paymentStatus = paymentStatus(line);
          }
        }
        return { items, hasMore: docs.length > 50 };
      }));
    });
  }
  return router;
}
