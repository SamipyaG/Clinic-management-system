// Separate file (= separate process) so the low booking limit does not affect the other public tests.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.PUBLIC_BOOKING_LIMIT = '2';
const URI = process.env.TEST_MONGO_URI_RL ?? 'mongodb://127.0.0.1:27017/clinic_test_public_rl';
const { createApp } = await import('../src/app.js');
const { Clinic } = await import('../src/models/Clinic.js');

let server;
let base;
let clinic;

before(async () => {
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  clinic = await Clinic.create({ name: 'RL Clinic' });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('booking endpoint is rate limited per IP', async () => {
  const statuses = [];
  for (let i = 0; i < 4; i += 1) {
    const res = await fetch(`${base}/api/v1/public/clinics/${clinic.id}/appointments`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bad: 'payload' }),
    });
    statuses.push(res.status);
  }
  assert.deepEqual(statuses, [400, 400, 429, 429]);
});
