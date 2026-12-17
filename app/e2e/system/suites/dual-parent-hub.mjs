/**
 * Hub dual-parent MQTT contracts & top-left parent badge E2E (no PWA UI).
 * Verifies max-2-parent claim, household_full, lock_epoch fencing, PARENT_PRESENCE badge states,
 * Seat 1 removal, Primary transfer + glass-code confirmation, and clean teardown.
 */
export default async function suite(h) {
  const clientMom = `dual_mom_${Date.now().toString(16)}`;
  const clientDad = `dual_dad_${Date.now().toString(16)}`;
  const clientGrandpa = `dual_gp_${Date.now().toString(16)}`;
  const adminTopic = `households/${h.HH}/hubs/${h.HUB_ID}/admin`;
  const cmdTopic = `households/${h.HH}/hubs/${h.HUB_ID}/cmd`;
  const inboundTopic = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/inbound`;
  const evtTopic = `households/${h.HH}/hubs/${h.HUB_ID}/evt`;
  const outboundTopic = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/outbound`;

  const mq = await h.mqttConnect(`dual_hub_test_${Date.now().toString(16)}`);
  await new Promise((res, rej) =>
    mq.subscribe([inboundTopic, evtTopic], { qos: 1 }, (e) => (e ? rej(e) : res()))
  );

  const sendAndWait = (topic, body, matchFn, timeoutMs = 8000) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        mq.off('message', onMsg);
        resolve(null);
      }, timeoutMs);
      const onMsg = (_t, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (matchFn(msg)) {
            clearTimeout(timer);
            mq.off('message', onMsg);
            resolve(msg);
          }
        } catch {
          /* ignore */
        }
      };
      mq.on('message', onMsg);
      mq.publish(topic, JSON.stringify(body), { qos: 1 });
    });

  try {
    // 0. Fresh Forget so we get a known clean Seat 0 + Pair QR nonce
    const logLen0 = h.hubLog().length;
    h.pressSimKey('u');
    await h.sleep(500);
    let nonce0 = '';
    for (let i = 0; i < 30; i++) {
      const slice = h.hubLog().slice(logLen0);
      const m = [...slice.matchAll(/Minted claim nonce=([a-z0-9]+)/g)];
      if (m.length) {
        nonce0 = m[m.length - 1][1];
        break;
      }
      await h.sleep(200);
    }
    if (!nonce0) {
      h.pressSimKey('p');
      await h.sleep(400);
      nonce0 = h.currentNonce();
    }
    if (!nonce0) throw new Error('No claim nonce minted after u/p');

    // 1. Primary (Mom) claims Seat 0
    const reqMomClaim = `dp_claim0_${Date.now()}`;
    const ackMom = await sendAndWait(
      adminTopic,
      {
        action: 'HUB_CLAIM',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        phone_name: 'Mom',
        request_id: reqMomClaim,
        nonce: nonce0,
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) => m.action === 'HUB_CLAIM_ACK' && m.request_id === reqMomClaim
    );
    h.record(
      'DP-HUB-01 Primary Mom claims Seat 0',
      ackMom?.ok === true ? 'PASS' : 'FAIL',
      JSON.stringify(ackMom)
    );
    if (!ackMom?.ok) return;

    // 2. Primary arms co-parent invite and Dad claims Seat 1
    const reqArm = `dp_arm_${Date.now()}`;
    const ackArm = await sendAndWait(
      cmdTopic,
      {
        action: 'ARM_COPARENT_INVITE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        request_id: reqArm,
        invite_nonce: 'cp1234',
        ttl_sec: 600,
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) =>
        (m.action === 'ARM_COPARENT_INVITE_ACK' || m.action === 'INVITE_ACK') &&
        m.request_id === reqArm
    );
    h.record(
      'DP-HUB-02 Primary arms Co-Parent invite',
      ackArm?.ok === true ? 'PASS' : 'FAIL',
      JSON.stringify(ackArm)
    );

    const reqDadClaim = `dp_claim1_${Date.now()}`;
    const ackDad = await sendAndWait(
      adminTopic,
      {
        action: 'HUB_CLAIM',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientDad,
        phone_name: 'Dad',
        join_mode: 'coparent',
        request_id: reqDadClaim,
        nonce: 'cp1234',
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) => m.action === 'HUB_CLAIM_ACK' && m.request_id === reqDadClaim
    );
    h.record(
      'DP-HUB-03 Co-Parent Dad claims Seat 1',
      ackDad?.ok === true && ackDad?.reason === 'coparent_joined' ? 'PASS' : 'FAIL',
      JSON.stringify(ackDad)
    );
    if (!ackDad?.ok) return;

    // 3. 3rd person rejected with household_full
    const reqGpClaim = `dp_claim2_${Date.now()}`;
    const ackGp = await sendAndWait(
      adminTopic,
      {
        action: 'HUB_CLAIM',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientGrandpa,
        phone_name: 'Grandpa',
        join_mode: 'coparent',
        request_id: reqGpClaim,
        nonce: 'cp1234',
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) => m.action === 'HUB_CLAIM_ACK' && m.request_id === reqGpClaim
    );
    h.record(
      'DP-HUB-04 3rd parent blocked as household_full',
      ackGp?.ok === false && ackGp?.reason === 'household_full' ? 'PASS' : 'FAIL',
      JSON.stringify(ackGp)
    );

    // 4. lock_epoch fencing: lock_epoch=5 succeeds for Dad, stale lock_epoch=4 rejected
    const nowSec = Math.floor(Date.now() / 1000);
    const baseChildren = [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 0,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [
          {
            quest_id: 'quest-brush',
            quest_name: 'Brush teeth',
            points: 15,
            start_time: nowSec + 3600,
            repeat_weekdays: 127,
            tz_offset_minutes: 0,
            estimate_duration_minutes: 15,
            has_voice_note: false,
            is_completed: false,
          },
        ],
      },
    ];

    const reqFence5 = `dp_sync5_${Date.now()}`;
    const ackFence5 = await sendAndWait(
      outboundTopic,
      {
        action: 'HOUSEHOLD_STATE_SYNC',
        schema_version: 3,
        version: 3,
        config_version: 10,
        lock_epoch: 5,
        client_id: clientDad,
        phone_name: 'Dad',
        request_id: reqFence5,
        expect_ack: true,
        timestamp: nowSec,
        children: baseChildren,
      },
      (m) => m.action === 'HOUSEHOLD_STATE_SYNC_ACK' && m.request_id === reqFence5
    );
    h.record(
      'DP-HUB-05 Fencing accepts higher lock_epoch=5',
      ackFence5?.ok === true && Number(ackFence5?.applied_lock_epoch) === 5 ? 'PASS' : 'FAIL',
      JSON.stringify(ackFence5)
    );

    const reqFence4 = `dp_sync4_${Date.now()}`;
    const ackFence4 = await sendAndWait(
      outboundTopic,
      {
        action: 'HOUSEHOLD_STATE_SYNC',
        schema_version: 3,
        version: 3,
        config_version: 11,
        lock_epoch: 4,
        client_id: clientMom,
        phone_name: 'Mom',
        request_id: reqFence4,
        expect_ack: true,
        timestamp: nowSec + 1,
        children: baseChildren,
      },
      (m) => m.action === 'HOUSEHOLD_STATE_SYNC_ACK' && m.request_id === reqFence4
    );
    h.record(
      'DP-HUB-06 Fencing rejects stale lock_epoch=4',
      ackFence4?.ok === false && ackFence4?.reason === 'stale_lock_epoch' ? 'PASS' : 'FAIL',
      JSON.stringify(ackFence4)
    );

    // 5. Top-left parent badge transitions via PARENT_PRESENCE
    // Wait briefly so LoadingScene / StandbyScene processes UI updates cleanly
    const badgeBefore = h.hubLog().length;
    mq.publish(
      cmdTopic,
      JSON.stringify({
        action: 'PARENT_PRESENCE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        seats: [
          { s: 0, n: 'Mom', on: true, ed: false },
          { s: 1, n: 'Dad', on: false, ed: false },
        ],
      }),
      { qos: 1 }
    );
    await h.sleep(500);
    mq.publish(
      cmdTopic,
      JSON.stringify({
        action: 'PARENT_PRESENCE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        seats: [
          { s: 0, n: 'Mom', on: true, ed: false },
          { s: 1, n: 'Dad', on: true, ed: false },
        ],
      }),
      { qos: 1 }
    );
    await h.sleep(500);
    mq.publish(
      cmdTopic,
      JSON.stringify({
        action: 'PARENT_PRESENCE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        seats: [
          { s: 0, n: 'Mom', on: true, ed: true },
          { s: 1, n: 'Dad', on: true, ed: false },
        ],
      }),
      { qos: 1 }
    );
    await h.sleep(600);
    const badgeSlice = h.hubLog().slice(badgeBefore);
    const hasOneOnline = /\[Display\] Top-left parent badge: 1_online:Mom/.test(badgeSlice);
    const hasTwoOnline = /\[Display\] Top-left parent badge: 2_online:Mom\+Dad/.test(badgeSlice);
    const hasTwoEditing = /\[Display\] Top-left parent badge: 2_online_editing:Mom/.test(badgeSlice);
    h.record(
      'DP-HUB-07 Top-left parent badge transitions',
      hasOneOnline && hasTwoOnline && hasTwoEditing ? 'PASS' : 'FAIL',
      `1_online=${hasOneOnline} 2_online=${hasTwoOnline} 2_editing=${hasTwoEditing}`
    );

    // 6. Seat 1 Removal + verify Dad sync rejected
    const reqRem = `dp_rem1_${Date.now()}`;
    const ackRem = await sendAndWait(
      adminTopic,
      {
        action: 'HUB_RELEASE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        target_seat: 1,
        request_id: reqRem,
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) => m.action === 'HUB_RELEASE_ACK' && m.request_id === reqRem
    );
    const reqDadAfterRem = `dp_dad_rem_${Date.now()}`;
    const ackDadAfterRem = await sendAndWait(
      outboundTopic,
      {
        action: 'HOUSEHOLD_STATE_SYNC',
        schema_version: 3,
        version: 3,
        config_version: 12,
        lock_epoch: 5,
        client_id: clientDad,
        request_id: reqDadAfterRem,
        expect_ack: true,
        timestamp: Math.floor(Date.now() / 1000),
        children: baseChildren,
      },
      (m) => m.action === 'HOUSEHOLD_STATE_SYNC_ACK' && m.request_id === reqDadAfterRem
    );
    h.record(
      'DP-HUB-08 Remove Seat 1 revokes Dad hub access',
      ackRem?.ok === true &&
        ackRem?.reason === 'coparent_removed' &&
        ackDadAfterRem?.ok === false &&
        (ackDadAfterRem?.reason === 'already_paired' || ackDadAfterRem?.reason === 'not_owner')
        ? 'PASS'
        : 'FAIL',
      `rem=${JSON.stringify(ackRem)} post=${JSON.stringify(ackDadAfterRem)}`
    );

    // 7. Re-enroll Dad via REGISTER_COPARENT then Transfer Primary via glass code
    const reqReg = `dp_reg1_${Date.now()}`;
    const ackReg = await sendAndWait(
      cmdTopic,
      {
        action: 'REGISTER_COPARENT',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        coparent_cid: clientDad,
        coparent_name: 'Dad',
        request_id: reqReg,
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) =>
        (m.action === 'REGISTER_COPARENT_ACK' || m.action === 'INVITE_ACK') &&
        m.request_id === reqReg
    );

    const prevCodeCount = [...h.hubLog().matchAll(/Unpair glass code \(test\): (\d{4})/g)].length;
    const reqXferChal = `dp_xfer_c_${Date.now()}`;
    const ackXferChal = await sendAndWait(
      adminTopic,
      {
        action: 'HUB_RELEASE',
        hub_id: h.HUB_ID,
        household_id: h.HH,
        client_id: clientMom,
        transfer_primary: true,
        request_id: reqXferChal,
        timestamp: Math.floor(Date.now() / 1000),
      },
      (m) => m.action === 'HUB_RELEASE_ACK' && m.request_id === reqXferChal
    );

    let xferCode = '';
    for (let i = 0; i < 30; i++) {
      const m = [...h.hubLog().matchAll(/Unpair glass code \(test\): (\d{4})/g)];
      if (m.length > prevCodeCount) {
        xferCode = m[m.length - 1][1];
        break;
      }
      await h.sleep(150);
    }

    const reqXferConf = `dp_xfer_ok_${Date.now()}`;
    const ackXferConf = xferCode
      ? await sendAndWait(
          adminTopic,
          {
            action: 'HUB_RELEASE',
            hub_id: h.HUB_ID,
            household_id: h.HH,
            client_id: clientMom,
            confirm_code: xferCode,
            transfer_primary: true,
            request_id: reqXferConf,
            timestamp: Math.floor(Date.now() / 1000),
          },
          (m) => m.action === 'HUB_RELEASE_ACK' && m.request_id === reqXferConf
        )
      : null;

    const reqDadPrimarySync = `dp_dad_pri_${Date.now()}`;
    const ackDadPrimary = await sendAndWait(
      outboundTopic,
      {
        action: 'HOUSEHOLD_STATE_SYNC',
        schema_version: 3,
        version: 3,
        config_version: 13,
        lock_epoch: 6,
        client_id: clientDad,
        request_id: reqDadPrimarySync,
        expect_ack: true,
        timestamp: Math.floor(Date.now() / 1000),
        children: baseChildren,
      },
      (m) => m.action === 'HOUSEHOLD_STATE_SYNC_ACK' && m.request_id === reqDadPrimarySync
    );
    h.record(
      'DP-HUB-09 Transfer Primary promotes Dad to Seat 0',
      ackReg?.ok === true &&
        ackXferChal?.ok === true &&
        ackXferConf?.ok === true &&
        ackXferConf?.reason === 'primary_transferred' &&
        ackDadPrimary?.ok === true
        ? 'PASS'
        : 'FAIL',
      `reg=${ackReg?.ok} chal=${ackXferChal?.ok} conf=${JSON.stringify(ackXferConf)} dadSync=${ackDadPrimary?.ok}`
    );
  } finally {
    mq.end(true);
    h.pressSimKey('u');
    await h.sleep(400);
  }
}
