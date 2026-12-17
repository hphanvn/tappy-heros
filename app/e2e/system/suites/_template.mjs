/** Template: copy to <id>.mjs, register in scripts/system-e2e/suites.json + GHA matrix. */
export default async function suite(h) {
  await h.ensurePairedAndSynced(true);
  // h.record('CASE-1', 'PASS'|'FAIL', 'detail');
  // h.pressSimKey('n'); h.shotSim(`${h.suiteId}-example.png`);
}
