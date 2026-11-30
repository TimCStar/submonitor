import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AppDatabase } from "../src/server/database.js";
import { ConfigStore } from "../src/server/config-store.js";
import { createSecretBox } from "../src/server/secrets.js";
import { calculateProportionalLimits, calculateSharedWeeklyLimit, estimateWeeklyQuota, publicQuotaSharing, QuotaSharingService } from "../src/server/quota-sharing.js";

function usage(percent = 10, cost = 100, userCost = 200) {
  return { seven_day: { utilization: percent, resets_at: new Date(Date.now() + 6 * 86400000).toISOString(),
    window_stats: { cost, user_cost: userCost } } };
}

function fixture(t, overrides = {}) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "submonitor-sharing-"));
  const db = new AppDatabase(path.join(directory, "test.sqlite"));
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const store = new ConfigStore(db, createSecretBox("quota-sharing-test-master-key-at-least-32"));
  const monitor = store.create({ name: "Shared Pro", baseUrl: "https://example.test", authSecret: "secret",
    sourceAccountId: 28, quotaSharingEnabled: true, quotaSharingGroupId: 11,
    quotaSharingReserveEnabled: true, quotaSharingReservePercent: 10,
    quotaSharingAutoRecalculateEnabled: true, quotaSharingDisplayEnabled: true, dryRun: false, ...overrides });
  const config = store.getPrivate(monitor.id);
  const calls = { usage: 0, writes: [], groups: 0 };
  const subs = [1, 2].map((id) => ({ id, user_id: id, group_id: 11, status: "active", weekly_usage_usd: 100, user: { status: "active" } }));
  const group = { id: 11, status: "active", platform: "openai", subscription_type: "subscription", weekly_limit_usd: 600 };
  const client = {
    async getAccountUsage() { calls.usage++; return usage(); },
    async getAccount() { return { id: 28, status: "active", platform: "openai", type: "oauth", group_ids: [11] }; },
    async getGroup() { calls.groups++; return group; },
    async listGroupAccounts() { return { items: [{ id: 28 }], pages: 1 }; },
    async listSubscriptions() { return { items: subs, pages: 1 }; },
    async updateGroupWeeklyLimit(id, limit) { calls.writes.push({ id, limit }); group.weekly_limit_usd = limit; },
  };
  const service = new QuotaSharingService({ database: db, configStore: store.forMonitor(monitor.id) });
  return { db, store, config, calls, client, service, subs, group };
}

test("weekly estimate preserves account and user billing units", () => {
  const value = estimateWeeklyQuota(usage());
  assert.equal(value.estimatedTotalUsd, 1000);
  assert.equal(value.estimatedUserTotalUsd, 2000);
  for (const percent of [0, 1, 4.9, 101, NaN]) assert.equal(estimateWeeklyQuota(usage(percent)), null);
  assert.equal(estimateWeeklyQuota(usage(10, 0)), null);
  const missingBilling = usage(); delete missingBilling.seven_day.window_stats.user_cost;
  assert.equal(estimateWeeklyQuota(missingBilling), null);
  const expired = usage(); expired.seven_day.resets_at = new Date(Date.now() - 1000).toISOString();
  assert.equal(estimateWeeklyQuota(expired), null);
});

test("equal ceilings reserve already spent quota and round down", () => {
  assert.equal(calculateSharedWeeklyLimit(1000, 100, [50, 50, 0, 0]), 250);
  assert.equal(calculateSharedWeeklyLimit(1000, 400, [400, 0, 0, 0]), 200);
  assert.equal(calculateSharedWeeklyLimit(1000, 400, [0, 0, 0]), 200);
  assert.equal(calculateSharedWeeklyLimit(100, 0, [0, 0, 0]), 33.33);
  assert.equal(calculateSharedWeeklyLimit(100, 100, [0, 0]), null);
  assert.equal(calculateSharedWeeklyLimit(100, 0, []), null);
});

test("all sharing switches default off and perform no additional upstream reads", async (t) => {
  const f = fixture(t, { quotaSharingEnabled: false, quotaSharingReserveEnabled: false,
    quotaSharingAutoRecalculateEnabled: false, quotaSharingDisplayEnabled: false });
  assert.equal(await f.service.refresh(f.config, f.client), null);
  assert.equal(f.calls.usage, 0);
  assert.deepEqual(f.calls.writes, []);
  const fresh = f.store.create({ name: "Default" });
  for (const key of ["quotaSharingEnabled", "quotaSharingReserveEnabled", "quotaSharingAutoRecalculateEnabled", "quotaSharingDisplayEnabled"]) assert.equal(fresh[key], false);
});

test("automatic sharing applies reserved user-billed budget once per interval", async (t) => {
  const f = fixture(t);
  const result = await f.service.refresh(f.config, f.client);
  assert.equal(result.status, "applied");
  assert.equal(result.distributableTotalUsd, 1800);
  assert.deepEqual(f.calls.writes, [{ id: 11, limit: 900 }]);
  assert.equal(f.subs[0].weekly_usage_usd, 100);
  await f.service.refresh(f.config, f.client);
  assert.equal(f.calls.usage, 1);
});

test("auto-sync writes any recommended change, including increases under 2%", async (t) => {
  const same = fixture(t);
  same.group.weekly_limit_usd = 900;
  const skipped = await same.service.refresh(same.config, same.client);
  assert.equal(skipped.status, "unchanged");
  assert.deepEqual(same.calls.writes, []);

  const bump = fixture(t);
  bump.group.weekly_limit_usd = 890; // (900-890)/890 ≈ 1.12%, previously skipped on auto-sync
  const applied = await bump.service.refresh(bump.config, bump.client);
  assert.equal(applied.status, "applied");
  assert.deepEqual(bump.calls.writes, [{ id: 11, limit: 900 }]);
});

test("turning reserve off allocates the full estimated budget", async (t) => {
  const f = fixture(t, { quotaSharingReserveEnabled: false });
  const result = await f.service.refresh(f.config, f.client);
  assert.equal(result.reservePercent, 0);
  assert.equal(result.recommendedWeeklyLimitUsd, 1000);
});

test("display-only mode estimates without reading or modifying the group", async (t) => {
  const f = fixture(t, { quotaSharingEnabled: false });
  const result = await f.service.refresh(f.config, f.client, { manual: true });
  assert.equal(result.status, "ready");
  assert.equal(f.calls.groups, 0);
  assert.deepEqual(f.calls.writes, []);
});

test("timer disabled previews until manual sync, and dry-run never writes", async (t) => {
  const f = fixture(t, { quotaSharingAutoRecalculateEnabled: false });
  assert.equal((await f.service.refresh(f.config, f.client)).status, "preview");
  assert.deepEqual(f.calls.writes, []);
  assert.equal((await f.service.refresh(f.config, f.client, { manual: true })).status, "applied");
  const dry = fixture(t, { dryRun: true });
  assert.equal((await dry.service.refresh(dry.config, dry.client, { manual: true })).status, "preview");
  assert.deepEqual(dry.calls.writes, []);
});

test("reset and insufficient sampling keep limits unchanged and discard old estimates", async (t) => {
  const f = fixture(t);
  await f.service.refresh(f.config, f.client);
  f.client.getAccountUsage = async () => usage(0);
  const result = await f.service.refresh(f.config, f.client, { force: true });
  assert.equal(result.status, "waiting");
  assert.equal(result.estimatedTotalUsd, undefined);
  assert.equal(f.calls.writes.length, 1);
});

test("non-dedicated groups are rejected before quota writes", async (t) => {
  const f = fixture(t);
  f.client.listGroupAccounts = async () => ({ items: [{ id: 28 }, { id: 29 }], pages: 1 });
  assert.equal((await f.service.refresh(f.config, f.client)).status, "error");
  assert.deepEqual(f.calls.writes, []);
  f.client.listGroupAccounts = async () => ({ items: [{ id: 28 }], pages: 1 });
  f.client.getAccount = async () => ({ status: "active", platform: "openai", type: "oauth", group_ids: [11, 12] });
  await assert.rejects(f.service.refresh(f.config, f.client, { manual: true }), /专用/);
  assert.deepEqual(f.calls.writes, []);
});

test("expired and inactive subscribers are excluded and no-user groups are not changed", async (t) => {
  const f = fixture(t);
  f.subs[0].expires_at = new Date(Date.now() - 1000).toISOString();
  f.subs[1].user.status = "disabled";
  const result = await f.service.refresh(f.config, f.client);
  assert.equal(result.subscriberCount, 0);
  assert.equal(result.status, "blocked");
  assert.deepEqual(f.calls.writes, []);
});

test("exhausted reserved budget never writes an unlimited zero limit", async (t) => {
  const f = fixture(t);
  f.client.getAccountUsage = async () => usage(95, 950, 950);
  assert.equal((await f.service.refresh(f.config, f.client)).status, "blocked");
  assert.deepEqual(f.calls.writes, []);
});

test("incomplete subscription pages and malformed dates never change live limits", async (t) => {
  const f = fixture(t);
  for (const result of [
    { items: f.subs, pages: "invalid" },
    { items: f.subs, pages: 1001 },
    { items: f.subs, pages: 1, total: 3 },
    { items: [{ ...f.subs[0], expires_at: "invalid" }], pages: 1 },
  ]) {
    f.client.listSubscriptions = async () => result;
    assert.equal((await f.service.refresh(f.config, f.client, { force: true })).status, "error");
    assert.deepEqual(f.calls.writes, []);
  }
});

test("configuration changed during reads cannot apply or republish stale calculations", async (t) => {
  const f = fixture(t);
  f.client.getAccountUsage = async () => {
    f.store.update(f.config.id, { ...f.store.getPublic(f.config.id), quotaSharingEnabled: false });
    return usage();
  };
  assert.equal(await f.service.refresh(f.config, f.client), null);
  assert.deepEqual(f.calls.writes, []);
  assert.equal(f.db.getSetting(`quota_sharing:${f.config.id}`), null);
});

test("config validation rejects duplicate pools and clears estimates when the group changes", (t) => {
  const f = fixture(t);
  assert.throws(() => f.store.create({ ...f.store.getPublic(f.config.id), name: "Duplicate" }), /重复分配/);
  assert.throws(() => f.store.update(f.config.id, { ...f.store.getPublic(f.config.id), quotaSharingReservePercent: 100 }), /quotaSharingReservePercent/);
  f.db.setSetting(`quota_sharing:${f.config.id}`, { estimatedTotalUsd: 1000 });
  f.store.update(f.config.id, { ...f.store.getPublic(f.config.id), quotaSharingGroupId: 12 });
  assert.equal(f.db.getSetting(`quota_sharing:${f.config.id}`), null);
});

test("public quota display is opt-in and excludes API errors, credentials and internal group IDs", () => {
  const state = { status: "error", estimatedTotalUsd: 1000, lastError: "secret upstream address", groupId: 11, authSecret: "secret" };
  assert.equal(publicQuotaSharing({ quotaSharingDisplayEnabled: false }, state), null);
  const serialized = JSON.stringify(publicQuotaSharing({ quotaSharingDisplayEnabled: true }, state));
  assert.equal(serialized.includes("1000"), true);
  for (const privateField of ["lastError", "groupId", "authSecret", "secret upstream"]) assert.equal(serialized.includes(privateField), false);
});

test("equal ceilings handle single users, users above the share, huge numbers and NaN", () => {
  assert.equal(calculateSharedWeeklyLimit(100, 30, [30]), 100);
  // 已超出份额的用户不会让其他人的剩余份额超出预算。
  assert.equal(calculateSharedWeeklyLimit(100, 90, [90, 0]), 10);
  assert.equal(calculateSharedWeeklyLimit(100, 99.995, [0]), null);
  assert.equal(calculateSharedWeeklyLimit(1e12, 0, [0, 0]), 5e11);
  for (const bad of [[NaN], [-1], [Infinity]]) assert.equal(calculateSharedWeeklyLimit(100, 0, bad), null);
  assert.equal(calculateSharedWeeklyLimit(NaN, 0, [0]), null);
});

test("proportional ceilings follow weights, keep spent quota and match equal split with unit weights", () => {
  const entries = (weights, used = weights.map(() => 0)) => weights.map((weight, index) => ({ userId: index + 1, weight, used: used[index] }));
  assert.deepEqual(calculateProportionalLimits(300, 0, entries([2, 1])).map((share) => share.recommendedLimitUsd), [200, 100]);
  for (const [total, pool, used] of [[1000, 100, [50, 50, 0, 0]], [1000, 400, [400, 0, 0, 0]], [100, 0, [0, 0, 0]]]) {
    const shares = calculateProportionalLimits(total, pool, entries(used.map(() => 1), used));
    assert.ok(shares.every((share) => share.recommendedLimitUsd === calculateSharedWeeklyLimit(total, pool, used)));
  }
  // 已用额度计入：剩余份额总和不超过剩余预算。
  const shares = calculateProportionalLimits(1000, 500, entries([1, 3], [400, 0]));
  const allowance = shares.reduce((sum, share) => sum + Math.max(0, share.recommendedLimitUsd - share.usedUsd), 0);
  assert.ok(allowance <= 500 + 1e-9);
  assert.equal(calculateProportionalLimits(100, 100, entries([1])), null);
  assert.equal(calculateProportionalLimits(100, 0, entries([0])), null);
  assert.equal(calculateProportionalLimits(100, 0, []), null);
});

test("proportional mode only previews per-user shares and never writes the group limit", async (t) => {
  const f = fixture(t, { quotaSharingMode: "proportional", quotaSharingWeights: "1:3" });
  f.subs[0].weekly_usage_usd = 0; f.subs[1].weekly_usage_usd = 0;
  for (const options of [{}, { manual: true }]) {
    const result = await f.service.refresh(f.config, f.client, options);
    assert.equal(result.status, "preview");
    assert.equal(result.mode, "proportional");
    assert.match(result.note, /订阅级限额接口/);
    assert.equal(result.recommendedWeeklyLimitUsd, null);
    // 可分配 1800，已用 200（账号口径），剩余 1600 按 3:1 分。
    assert.deepEqual(result.proportionalShares.map((share) => [share.userId, share.weight, share.recommendedLimitUsd]), [[1, 3, 1200], [2, 1, 400]]);
  }
  assert.deepEqual(f.calls.writes, []);
  const view = publicQuotaSharing(f.store.getPrivate(f.config.id), f.db.getSetting(`quota_sharing:${f.config.id}`));
  assert.equal(view.mode, "proportional");
  assert.equal(view.proportionalMinLimitUsd, 400);
  assert.equal(view.proportionalMaxLimitUsd, 1200);
  assert.equal(JSON.stringify(view).includes("proportionalShares"), false);
});

test("equal split stays the default mode for new and existing monitors", async (t) => {
  const f = fixture(t);
  assert.equal(f.config.quotaSharingMode, "equal");
  assert.deepEqual(f.config.quotaSharingWeights, {});
  const result = await f.service.refresh(f.config, f.client);
  assert.equal(result.mode, "equal");
  assert.equal(result.status, "applied");
  assert.equal(publicQuotaSharing(f.config, result).mode, "equal");
});

test("mode and interval changes are part of the stale-result signature", (t) => {
  const f = fixture(t);
  for (const change of [{ quotaSharingMode: "proportional" }, { quotaSharingIntervalSeconds: 900 }, { quotaSharingWeights: { 1: 2 } }]) {
    assert.notEqual(f.service.signature({ ...f.config, ...change }), f.service.signature(f.config));
  }
});

test("a busy pool skips automatic refreshes instead of failing the poll", async (t) => {
  const f = fixture(t);
  let release;
  f.client.getAccountUsage = () => new Promise((resolve) => { release = () => resolve(usage()); });
  const first = f.service.refresh(f.config, f.client, { manual: true });
  await Promise.resolve();
  assert.equal(await f.service.refresh(f.config, f.client, { force: true }), null);
  await assert.rejects(f.service.refresh(f.config, f.client, { manual: true }), /正在重算/);
  release();
  assert.equal((await first).status, "applied");
});
