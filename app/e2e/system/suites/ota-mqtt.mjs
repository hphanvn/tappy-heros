/**
 * Hub OTA over HFMP /cmd — claim, FIRMWARE_UPDATE / ota_start, expect downloading ACK
 * and SimOta SUCCESS (simulator applies firmware_version=sim-2.0.0).
 */
export default async function suite(h) {
  h.pressSimKey('p');
  await h.sleep(400);
  let nonce = h.currentNonce();
  for (let i = 0; i < 20 && !nonce; i++) {
    await h.sleep(200);
    nonce = h.currentNonce();
  }
  if (!nonce) throw new Error('no claim nonce');

  let claimAck = await h.mqttClaim(nonce);
  if (claimAck?.reason === 'already_paired') {
    h.pressSimKey('u');
    await h.sleep(600);
    h.pressSimKey('p');
    await h.sleep(400);
    nonce = h.currentNonce();
    for (let i = 0; i < 20 && !nonce; i++) {
      await h.sleep(200);
      nonce = h.currentNonce();
    }
    claimAck = await h.mqttClaim(nonce);
  }
  const claimed = claimAck?.ok === true;
  h.record('OTA-MQTT-01 Claim hub', claimed ? 'PASS' : 'FAIL', JSON.stringify(claimAck));
  if (!claimed) return;

  const client = await h.mqttConnect(`ota_${Date.now().toString(16)}`);
  const inbound = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/inbound`;
  const evt = `households/${h.HH}/hubs/${h.HUB_ID}/evt`;
  const cmd = `households/${h.HH}/hubs/${h.HUB_ID}/cmd`;
  await new Promise((res, rej) =>
    client.subscribe(inbound, { qos: 1 }, (e) => (e ? rej(e) : res()))
  );
  await new Promise((res, rej) =>
    client.subscribe(evt, { qos: 1 }, (e) => (e ? rej(e) : res()))
  );

  const requestId = `ota_${Date.now()}`;
  const acks = [];
  const ackP = new Promise((resolve) => {
    const t = setTimeout(() => resolve(acks.slice()), 20000);
    client.on('message', (_topic, payload) => {
      try {
        const msg = JSON.parse(payload.toString());
        const isOtaAck =
          msg.action === 'FIRMWARE_UPDATE_ACK' ||
          msg.kind === 'ota_ack';
        if (!isOtaAck) return;
        if (msg.request_id !== requestId && msg.corr !== requestId) return;
        acks.push(msg);
        if (msg.ok === true && /download/i.test(String(msg.reason || ''))) {
          clearTimeout(t);
          resolve(acks.slice());
        }
        if (msg.ok === false) {
          clearTimeout(t);
          resolve(acks.slice());
        }
      } catch {
        /* ignore */
      }
    });
  });

  const ts = Math.floor(Date.now() / 1000);
  // Mirror production PWA: send the binary URL (phone already resolved the CDN manifest).
  const binaryUrl = 'https://cdn.kiddoji.com/ota/firmware-v-sim.signed.bin';
  client.publish(
    cmd,
    JSON.stringify({
      schema: 'hfmp/1',
      v: 1,
      mode: 'ota',
      kind: 'ota_start',
      id: requestId,
      action: 'FIRMWARE_UPDATE',
      hub_id: h.HUB_ID,
      household_id: h.HH,
      client_id: h.OWNER,
      cid: h.OWNER,
      request_id: requestId,
      url: binaryUrl,
      expect_ack: true,
      timestamp: ts,
      ts,
    }),
    { qos: 1 }
  );

  const got = await ackP;
  client.end(true);

  const okAck = got.find((a) => a.ok === true && /download/i.test(String(a.reason || '')));
  const failAck = got.find((a) => a.ok === false);
  h.record(
    'OTA-MQTT-02 ACK downloading_binary (PWA-resolved URL)',
    okAck && !failAck ? 'PASS' : 'FAIL',
    JSON.stringify(got)
  );

  const applied = await h.waitForHubLog(/SimOta\] SUCCESS applied firmware_version=sim-2\.0\.0/, 15000);
  h.record(
    'OTA-MQTT-03 Sim applies new firmware_version',
    applied ? 'PASS' : 'FAIL',
    applied ? 'sim-2.0.0' : h.hubTail(40)
  );
}
