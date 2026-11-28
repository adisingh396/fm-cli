const assert = require('node:assert/strict');
const { transferSummary, leagueScoringSummary } = require('../web/editorial.js');
const summary = transferSummary([
  { kind: 'permanent', fee_m: 10, agent_fee_m: 1, signing_bonus_m: 2 },
  { kind: 'permanent', fee_m: 0 },
  { kind: 'permanent', fee_m: null },
  { kind: 'loan', fee_m: 0 },
  { kind: 'loan_return', fee_m: null },
  { kind: 'exchange', fee_m: 0 },
  { kind: 'permanent', fee_m: 0, fee_nominal_m: 1 }
]);
assert.deepEqual(summary.counts, { paid: 2, free: 1, loan: 1, loan_return: 1, exchange: 1, unknown: 1 });
assert.equal(summary.moves, 6);
assert.equal(summary.transactions, 7);
assert.equal(summary.fees, 10);
assert.equal(summary.missingFees, 2);
assert.equal(summary.signingBonuses, 2);
assert.equal(transferSummary([]).moves, 0);
assert.equal(leagueScoringSummary({}).observed, null);
assert.equal(leagueScoringSummary({ observed_scoring: { matches: 0, goals_per_match: null } }).observed, null);
const comparison = leagueScoringSummary({ calibration: { reference_goals_per_match: 2.5 },
  observed_scoring: { matches: 5, goals_per_match: 3 } });
assert.ok(Math.abs(comparison.difference - 0.2) < 1e-9);
assert.equal(comparison.matches, 5);
console.log('12 calibration UI assertions passed');
