import test from 'node:test';
import assert from 'node:assert/strict';
import { columns, importColumns, parseEmployees, suggestions, toUserInput, type ImportKey } from './employee-import';

test('CSV preserves quoted commas, escaped quotes, multiline values and leading zeros', () => {
  const header = columns.map(label => (label.includes(',') ? `"${label}"` : label)).join(',');
  assert.deepEqual(parseEmployees(`\uFEFF${header}\r\n001,"A, B",a@example.com,"ab""c\ndef",MALE,A,B,,,,,,,\r\n`), [['001', 'A, B', 'a@example.com', 'ab"c\ndef', 'MALE', 'A', 'B', '', '', '', '', '', '', '']]);
  assert.throws(() => parseEmployees(`${header}\n"broken`));
  assert.throws(() => parseEmployees(`${header},role\na`));
});
test('suggest only the group mode; retain tied candidates for manual choice', () => {
  assert.deepEqual(suggestions('unit-a', ['Unit A', 'Unit A', 'UNIT A', 'Unit B']), ['Unit A']);
  assert.deepEqual(suggestions('Unit A', ['Unit A', 'UNIT A']), ['UNIT A', 'Unit A']);
  assert.deepEqual(suggestions('unit C', ['Unit A']), []);
});

test('template labels map to form values (gender, shift, month, roster preset)', () => {
  const cells = Object.fromEntries(importColumns.map(({ key }) => [key, ''])) as Record<ImportKey, string>;
  Object.assign(cells, { name: 'Budi', email: 'B@X.ID', password: 'secret1', gender: 'Perempuan', workType: 'Shift', quotaResetMonth: '7 - Juli', quotaResetDay: '15', totalQuota: '10', rosterPattern: 'KKKKLL (4 kerja / 2 libur)' });
  const input = toUserInput(cells);
  assert.equal(input.gender, 'FEMALE');
  assert.equal(input.workType, 'SHIFT');
  assert.equal(input.quotaResetMonth, 7);
  assert.equal(input.quotaResetDay, 15);
  assert.equal(input.totalQuota, 10);
  assert.equal(input.rosterPattern, 'KKKKLL');
  assert.equal(input.email, 'b@x.id');
  assert.equal(toUserInput({ ...cells, gender: 'male', workType: '', quotaResetMonth: 'Maret' }).gender, 'MALE');
  assert.equal(toUserInput({ ...cells, workType: '', quotaResetMonth: 'Maret' }).quotaResetMonth, 3);
  assert.equal(toUserInput({ ...cells, joinDate: '44931' }).joinDate, '2023-01-05');
  assert.equal(toUserInput({ ...cells, joinDate: '2024-07-01' }).joinDate, '2024-07-01');
});
