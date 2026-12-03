import { snapshotTransaction } from './database.js';

export const payrollCurrency = 'PKR';
const workspace = { _id: 'workspace' };
const initialized = new WeakMap();

async function initialize(db) {
  const settings = db.collection('payrollSettings');
  await settings.updateOne(workspace, { $setOnInsert: { sequence: 0, version: 0 } }, { upsert: true });
  await Promise.all([
    db.collection('payrollMembers').createIndex({ status: 1 }),
    db.collection('payrollPeriods').createIndex({ year: 1, month: 1 }, { unique: true }),
    db.collection('payrollLines').createIndexes([
      { key: { period: -1, name: 1, id: 1 } },
      { key: { memberId: 1, period: -1 }, unique: true },
    ]),
    db.collection('payrollPayments').createIndexes([
      { key: { period: 1, date: -1, createdAt: -1, id: 1 } },
      { key: { memberId: 1, date: -1 } },
      { key: { currency: 1, date: 1 } },
      { key: { batchId: 1, lineId: 1 }, unique: true },
    ]),
    db.collection('payrollOutsourced').createIndex({ 'payment.date': 1 }),
    db.collection('payrollAudit').createIndex({ period: 1, createdAt: -1 }),
    db.collection('payrollPaymentBatches').createIndex({ period: 1 }),
    db.collection('payrollRequests').createIndexes([
      { key: { userId: 1, key: 1 }, unique: true },
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    ]),
  ]);
  if (!(await settings.findOne(workspace)).nativePkr) {
    await snapshotTransaction(db.client, async session => {
      const state = await updatePayrollSettings(db, session, { $inc: { version: 1 } });
      if (state.nativePkr) return;
      // Update the denomination only. All saved salary, summary, and payment amounts stay intact.
      for (const name of ['payrollMembers', 'payrollPeriods', 'payrollLines', 'payrollPayments']) {
        await db.collection(name).updateMany({ currency: { $ne: payrollCurrency } },
          { $set: { currency: payrollCurrency } }, { session });
      }
      await db.collection('payrollRequests').updateMany({ 'data.currency': { $exists: true, $ne: payrollCurrency } },
        { $set: { 'data.currency': payrollCurrency } }, { session });
      // Older payrolls stored the sequence elsewhere. Recover it from payroll's own records.
      let sequence = 0;
      for await (const member of db.collection('payrollMembers').find({}, { session, projection: { employeeId: 1 } })) {
        const suffix = /^EMP-(\d+)$/.exec(member.employeeId)?.[1];
        const number = Number(suffix);
        if (Number.isSafeInteger(number)) sequence = Math.max(sequence, number);
      }
      await updatePayrollSettings(db, session, {
        $max: { sequence }, $set: { nativePkr: true }, $unset: { currency: '' },
      });
    });
  }
}

export function ensurePayrollStorage(db) {
  if (!initialized.has(db)) {
    const pending = initialize(db);
    initialized.set(db, pending);
    pending.catch(() => initialized.delete(db));
  }
  return initialized.get(db);
}

export const updatePayrollSettings = (db, session, update) =>
  db.collection('payrollSettings').findOneAndUpdate(workspace, update, { session, returnDocument: 'after' });

export function payrollTransaction(db, callback, { readOnly = false } = {}) {
  return snapshotTransaction(db.client, async session => {
    if (!readOnly) await updatePayrollSettings(db, session, { $inc: { version: 1 } });
    return callback(session);
  });
}
