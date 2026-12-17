/**
 * Hub MQTT pair / unpair contracts (no PWA UI).
 * Covers claim, release challenge, wrong code, cancel, confirm, reclaim, glass Forget.
 */
export default async function suite(h) {
  // --- Claim ---
  h.pressSimKey('p');
  await h.sleep(400);
  let nonce = h.currentNonce();
  for (let i = 0; i < 20 && !nonce; i++) {
    await h.sleep(200);
    nonce = h.currentNonce();
  }
  if (!nonce) throw new Error('no claim nonce');

  const claimAck = await h.mqttClaim(nonce);
  const claimed =
    claimAck?.ok === true ||
    claimAck?.reason === 'already_paired' ||
    /HUB_CLAIM ok|claimed|already_paired/.test(h.hubTail(40));
  h.record(
    'PU-MQTT-01 Claim hub',
    claimed ? 'PASS' : 'FAIL',
    JSON.stringify(claimAck)
  );
  if (!claimed) return;

  // Ensure we are the owner for release (reclaim if already_paired from prior suite).
  if (claimAck?.reason === 'already_paired') {
    const logLen = h.hubLog().length;
    h.pressSimKey('u'); // Forget phone from glass — auto Pair QR
    nonce = '';
    for (let i = 0; i < 40; i++) {
      const minted = [...h.hubLog().slice(logLen).matchAll(/Minted claim nonce=([a-z0-9]+)/g)];
      if (minted.length) {
        nonce = minted[minted.length - 1][1];
        break;
      }
      await h.sleep(150);
    }
    if (!nonce) {
      h.record('PU-MQTT-01b Reclaim after Forget', 'FAIL', 'no auto Pair QR nonce after Forget');
      return;
    }
    const reclaim = await h.mqttClaim(nonce);
    h.record(
      'PU-MQTT-01b Reclaim after Forget',
      reclaim?.ok ? 'PASS' : 'FAIL',
      JSON.stringify(reclaim)
    );
    if (!reclaim?.ok) return;
  }

  // --- Release challenge (code never on MQTT) ---
  const challenge = await h.mqttRelease();
  const awaiting =
    challenge?.ok === true && String(challenge?.reason || '') === 'awaiting_code';
  const noCodeOnWire = !JSON.stringify(challenge || {}).includes('confirm_code');
  h.record(
    'PU-MQTT-02 Release arms glass code',
    awaiting && noCodeOnWire ? 'PASS' : 'FAIL',
    JSON.stringify(challenge)
  );

  let code = h.currentUnpairCode();
  for (let i = 0; i < 20 && !code; i++) {
    await h.sleep(150);
    code = h.currentUnpairCode();
  }
  h.record(
    'PU-MQTT-03 Glass code logged for tests',
    /^\d{4}$/.test(code) ? 'PASS' : 'FAIL',
    code || 'missing'
  );

  // --- Wrong code ---
  const wrong = await h.mqttRelease({ confirmCode: '0000' });
  h.record(
    'PU-MQTT-04 Wrong code rejected',
    wrong?.ok === false && /wrong_code/i.test(String(wrong?.reason || ''))
      ? 'PASS'
      : 'FAIL',
    JSON.stringify(wrong)
  );

  // --- Cancel ---
  const cancel = await h.mqttRelease({ cancel: true });
  h.record(
    'PU-MQTT-05 Cancel clears challenge',
    cancel?.ok === true && /cancelled/i.test(String(cancel?.reason || ''))
      ? 'PASS'
      : 'FAIL',
    JSON.stringify(cancel)
  );

  // Still owned — second phone claim without nonce should fail already_paired.
  h.pressSimKey('p');
  await h.sleep(400);
  // Claim as a different client via raw publish
  {
    const client = await h.mqttConnect(`other_${Date.now().toString(16)}`);
    const inbound = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/inbound`;
    const admin = `households/${h.HH}/hubs/${h.HUB_ID}/admin`;
    await new Promise((res, rej) =>
      client.subscribe(inbound, { qos: 1 }, (e) => (e ? rej(e) : res()))
    );
    const requestId = `claim_other_${Date.now()}`;
    const ackP = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 6000);
      client.on('message', (_t, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (msg.action === 'HUB_CLAIM_ACK' && msg.request_id === requestId) {
            clearTimeout(t);
            resolve(msg);
          }
        } catch {
          /* ignore */
        }
      });
    });
    client.publish(
      admin,
      JSON.stringify({
        action: 'HUB_CLAIM',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: `other_${h.OWNER}`,
        request_id: requestId,
        timestamp: Math.floor(Date.now() / 1000),
      }),
      { qos: 1 }
    );
    const ack = await ackP;
    client.end(true);
    h.record(
      'PU-MQTT-06 Second client blocked while owned',
      ack?.ok === false && /already_paired/i.test(String(ack?.reason || ''))
        ? 'PASS'
        : 'FAIL',
      JSON.stringify(ack)
    );
  }

  // --- Confirm release with glass code ---
  // Re-arm mints a *new* code — wait for a fresh log line (do not reuse 4821).
  const codeLineCount = () =>
    [...h.hubLog().matchAll(/Unpair glass code \(test\): (\d{4})/g)].length;
  const prevCodeLines = codeLineCount();
  const challenge2 = await h.mqttRelease();
  if (!(challenge2?.ok && challenge2?.reason === 'awaiting_code')) {
    h.record('PU-MQTT-07 Confirm release', 'FAIL', `re-arm failed: ${JSON.stringify(challenge2)}`);
    return;
  }
  code = '';
  for (let i = 0; i < 30; i++) {
    const matches = [...h.hubLog().matchAll(/Unpair glass code \(test\): (\d{4})/g)];
    if (matches.length > prevCodeLines) {
      code = matches[matches.length - 1][1];
      break;
    }
    await h.sleep(100);
  }
  const logLenBeforeRelease = h.hubLog().length;
  const released = await h.mqttRelease({ confirmCode: code });
  h.record(
    'PU-MQTT-07 Confirm release',
    released?.ok === true && /released|already_unpaired/i.test(String(released?.reason || ''))
      ? 'PASS'
      : 'FAIL',
    `code=${code} ${JSON.stringify(released)}`
  );

  // --- Auto Pair QR after release (no manual 'p') ---
  const prevNonce = nonce;
  nonce = '';
  for (let i = 0; i < 40; i++) {
    const slice = h.hubLog().slice(logLenBeforeRelease);
    const minted = [...slice.matchAll(/Minted claim nonce=([a-z0-9]+)/g)];
    if (minted.length) {
      nonce = minted[minted.length - 1][1];
      break;
    }
    await h.sleep(150);
  }
  const autoQr =
    !!nonce &&
    nonce !== prevNonce &&
    /Pair QR requested|Pair QR:|Unpaired recover/i.test(h.hubLog().slice(logLenBeforeRelease));
  h.record(
    'PU-MQTT-07b Auto Pair QR after unpair',
    autoQr ? 'PASS' : 'FAIL',
    autoQr ? `nonce=${nonce}` : `nonce=${nonce || 'missing'} log=${h.hubTail(20)}`
  );
  if (!nonce) return;

  const reclaimAck = await h.mqttClaim(nonce);
  h.record(
    'PU-MQTT-08 Reclaim after unpair',
    reclaimAck?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(reclaimAck)
  );

  // --- Glass Forget phone ---
  const logLenBeforeForget = h.hubLog().length;
  h.pressSimKey('u');
  await h.sleep(700);
  const forgot = /Forget phone|owner cleared|already unpaired/i.test(h.hubTail(40));
  h.record(
    'PU-MQTT-09 Glass Forget phone (U)',
    forgot ? 'PASS' : 'FAIL',
    forgot ? 'owner cleared / Pair QR' : h.hubTail(15)
  );

  nonce = '';
  for (let i = 0; i < 40; i++) {
    const slice = h.hubLog().slice(logLenBeforeForget);
    const minted = [...slice.matchAll(/Minted claim nonce=([a-z0-9]+)/g)];
    if (minted.length) {
      nonce = minted[minted.length - 1][1];
      break;
    }
    await h.sleep(150);
  }
  h.record(
    'PU-MQTT-09b Auto Pair QR after Forget',
    nonce ? 'PASS' : 'FAIL',
    nonce ? `nonce=${nonce}` : h.hubTail(20)
  );
  if (!nonce) return;

  const afterForget = await h.mqttClaim(nonce);
  h.record(
    'PU-MQTT-10 Claim after Forget',
    afterForget?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(afterForget)
  );
}
