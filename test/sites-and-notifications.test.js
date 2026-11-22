import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ConfigStore } from "../src/server/config-store.js";
import { AppDatabase } from "../src/server/database.js";
import { buildWebhookPayload, createNotifier } from "../src/server/notifier.js";
import { createSecretBox } from "../src/server/secrets.js";

function setupContext(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "submonitor-sn-"));
  const database = new AppDatabase(path.join(directory, "test.sqlite"));
  const secretBox = createSecretBox("sites-and-notifications-test-master-key-32");
  const store = new ConfigStore(database, secretBox);
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { directory, database, secretBox, store };
}

test("sites encrypt secrets, propagate live updates to bound monitors, and block deletion when bound", (t) => {
  const { database, store } = setupContext(t);
  const site = store.createSite({
    name: "Prod Sub2API",
    provider: "sub2api",
    baseUrl: "https://prod.sub2api.test",
    authType: "apiKey",
    authSecret: "site-secret-1",
    note: "primary node",
  });
  assert.equal(site.authSecretConfigured, true);
  assert.equal(site.boundMonitorCount, 0);
  assert.equal(Object.hasOwn(site, "authSecret"), false);
  assert.equal(Object.hasOwn(site, "authSecretCipher"), false);

  const monitor = store.create({
    name: "Codex Main",
    siteId: site.id,
    sourceAccountId: 101,
    enabled: true,
    dryRun: false,
  });
  assert.equal(monitor.siteId, site.id);
  assert.equal(monitor.siteName, "Prod Sub2API");
  assert.equal(monitor.baseUrl, "https://prod.sub2api.test");
  assert.equal(store.getPrivate(monitor.id).authSecret, "site-secret-1");

  database.createEvent({
    id: `${monitor.id}:101:7d:1000`,
    monitorId: monitor.id,
    monitorName: monitor.name,
    status: "pending",
    sourceAccountId: 101,
    window: "7d",
    baseline: { resetAt: 1000, usedPercent: 12 },
    resetSnapshot: { resetAt: 2000, usedPercent: 0 },
    confirmedAt: new Date().toISOString(),
    actions: { sourceRecovery: { status: "pending" }, targetAccounts: {}, subscriptions: {} },
  });

  // Block deleting a bound site
  assert.throws(() => store.deleteSite(site.id), /绑定此站点/);
  // Block changing provider while monitors are bound
  assert.throws(() => store.updateSite(site.id, { provider: "cpr" }), /无法切换后端类型/);

  // Updating site secret and baseUrl propagates automatically and resets baseline/pending events
  const updated = store.updateSite(site.id, {
    baseUrl: "https://prod-v2.sub2api.test",
    authSecret: "site-secret-2",
  });
  assert.equal(updated.baselineChanged, true);
  assert.deepEqual(updated.affectedMonitorIds, [monitor.id]);
  assert.equal(store.getPublic(monitor.id).baseUrl, "https://prod-v2.sub2api.test");
  assert.equal(store.getPrivate(monitor.id).authSecret, "site-secret-2");
  assert.equal(database.getEvent(`${monitor.id}:101:7d:1000`).status, "cancelled");

  // Unbind and then delete
  store.update(monitor.id, { ...store.getPublic(monitor.id), siteId: null, baseUrl: "https://other.test", authSecret: "m-secret" });
  assert.equal(store.deleteSite(site.id), true);
});

test("extractSiteFromMonitor migrates inline connection without re-entering secrets", (t) => {
  const { store } = setupContext(t);
  const monitor = store.create({
    name: "Legacy Inline",
    provider: "cpr",
    baseUrl: "https://cpr.legacy.test",
    authType: "jwt",
    authSecret: "legacy-jwt-token",
    sourceAccountId: "acc_legacy",
    enabled: false,
  });

  const extracted = store.extractSiteFromMonitor(monitor.id, { name: "Extracted CPR" });
  assert.equal(extracted.site.name, "Extracted CPR");
  assert.equal(extracted.site.provider, "cpr");
  assert.equal(extracted.site.baseUrl, "https://cpr.legacy.test");
  assert.equal(extracted.site.boundMonitorCount, 1);
  assert.equal(extracted.monitor.siteId, extracted.site.id);
  assert.equal(store.getPrivate(monitor.id).authSecret, "legacy-jwt-token");
});

test("setEnabled validates site & source account readiness and toggles cleanly", (t) => {
  const { store } = setupContext(t);
  const site = store.createSite({
    name: "Node",
    provider: "sub2api",
    baseUrl: "https://node.test",
    authType: "apiKey",
    authSecret: "k",
  });
  const incomplete = store.create({ name: "Draft", siteId: site.id });
  assert.throws(() => store.setEnabled(incomplete.id, true), /源账号/);

  store.update(incomplete.id, { ...incomplete, sourceAccountId: 7 });
  const enabled = store.setEnabled(incomplete.id, true);
  assert.equal(enabled.enabled, true);
  const paused = store.setEnabled(incomplete.id, false);
  assert.equal(paused.enabled, false);
});

test("notification channels support telegram, bark, email, webhook with encryption and cascade cleanup", (t) => {
  const { store } = setupContext(t);

  const tg = store.createNotificationChannel({
    name: "Ops TG",
    type: "telegram",
    enabled: true,
    isDefault: true,
    events: ["reset", "action_failure"],
    config: { botToken: "tg-secret", chatId: "-100123" },
  });
  const bark = store.createNotificationChannel({
    name: "iPhone Bark",
    type: "bark",
    config: { key: "bark-secret", server: "https://bark.example.test", group: "Ops" },
  });
  const email = store.createNotificationChannel({
    name: "Ops Mail",
    type: "email",
    config: { smtpHost: "smtp.example.test", smtpPort: 587, smtpUser: "bot", smtpPass: "mail-secret", from: "a@b.c", to: "x@y.z" },
  });
  const webhook = store.createNotificationChannel({
    name: "Feishu Hook",
    type: "webhook",
    config: { url: "https://open.feishu.cn/open-apis/bot/v2/hook/abc?k=1", format: "feishu", secret: "bearer-secret" },
  });

  // Ensure secrets never leak in public objects
  const publicList = store.listNotificationChannelsPublic();
  const serialized = JSON.stringify(publicList);
  for (const secret of ["tg-secret", "bark-secret", "mail-secret", "bearer-secret", "Cipher"]) {
    assert.equal(serialized.includes(secret), false, `${secret} leaked into public channel list`);
  }

  assert.equal(tg.config.botTokenConfigured, true);
  assert.equal(bark.config.keyConfigured, true);
  assert.equal(email.config.smtpPassConfigured, true);
  assert.equal(webhook.config.secretConfigured, true);
  assert.equal(webhook.config.url, "https://open.feishu.cn/open-apis/bot/v2/hook/abc?k=1");

  const monitor = store.create({
    name: "Notified Monitor",
    notifyEnabled: true,
    notificationChannelIds: [tg.id, webhook.id],
  });
  const priv = store.getPrivate(monitor.id);
  assert.equal(priv.notificationChannels.length, 2);
  assert.equal(priv.notificationChannels[0].config.botToken, "tg-secret");
  assert.equal(priv.notificationChannels[1].config.secret, "bearer-secret");

  // Pausing channel excludes it from active runtime resolution
  store.updateNotificationChannel(tg.id, { enabled: false });
  assert.equal(store.getPrivate(monitor.id).notificationChannels.length, 1);

  // Deleting channel cleans up monitor references
  store.deleteNotificationChannel(webhook.id);
  assert.deepEqual(store.getPublic(monitor.id).notificationChannelIds, [tg.id]);
});

test("notifier dispatches reusable channels with event filtering, webhook formats, and direct channel test", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (String(url).includes("day.app")) {
      return { ok: true, json: async () => ({ code: 200 }) };
    }
    return { ok: true, json: async () => ({ ok: true, code: 0, errcode: 0 }) };
  };
  const notifier = createNotifier({ fetchImpl });

  const config = {
    notifyEnabled: true,
    notificationChannels: [
      {
        id: "c1",
        name: "Reset Only TG",
        type: "telegram",
        enabled: true,
        events: ["reset"],
        config: { botToken: "tok1", chatId: "99" },
      },
      {
        id: "c2",
        name: "Feishu Hook",
        type: "webhook",
        enabled: true,
        events: ["reset", "usage_alert", "action_failure"],
        config: { url: "https://hook.test/feishu", format: "feishu", secret: "wh-sec" },
      },
      {
        id: "c3",
        name: "Paused Bark",
        type: "bark",
        enabled: false,
        events: ["reset"],
        config: { key: "bk", server: "" },
      },
    ],
  };

  // usage_alert should trigger c2 only (c1 only subscribes to reset, c3 is paused)
  const alertResults = await notifier.notifyUsageAlert(config, {
    monitorName: "NodeA",
    selector: "7d",
    usedPercent: 85,
    threshold: 80,
    resetAt: 0,
  });
  assert.equal(alertResults.length, 1);
  assert.equal(alertResults[0].channelId, "c2");
  assert.equal(alertResults[0].ok, true);
  assert.equal(calls[0].url, "https://hook.test/feishu");
  assert.equal(calls[0].options.headers.Authorization, "Bearer wh-sec");
  assert.equal(JSON.parse(calls[0].options.body).msg_type, "text");

  // Webhook payload formats
  assert.equal(buildWebhookPayload("dingtalk", "T", "L1\nL2").msgtype, "markdown");
  assert.equal(buildWebhookPayload("wecom", "T", "L1").msgtype, "markdown");
  assert.match(buildWebhookPayload("discord", "T", "L1").content, /\*\*T\*\*/);
  assert.equal(buildWebhookPayload("json", "T", "L1", { eventType: "reset" }).eventType, "reset");

  // Direct channel test works even when channel.enabled is false
  await notifier.testNotificationChannel(config.notificationChannels[2]);
  assert.equal(calls[1].url, "https://api.day.app/push");
});

test("legacy connection_templates rows migrate automatically into sites table", (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "submonitor-migrate-"));
  const dbPath = path.join(directory, "test.sqlite");
  const secretBox = createSecretBox("sites-and-notifications-test-master-key-32");
  const firstDb = new AppDatabase(dbPath);
  const cipher = secretBox.encrypt("migrated-secret");
  const now = new Date().toISOString();
  firstDb.db.prepare(`
    INSERT INTO connection_templates(id, name, provider, base_url, auth_type, auth_secret_cipher, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run("tpl-1", "Legacy Tpl", "sub2api", "https://legacy.tpl.test", "apiKey", cipher, now, now);
  firstDb.close();

  const reopened = new AppDatabase(dbPath);
  t.after(() => {
    reopened.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const migratedStore = new ConfigStore(reopened, secretBox);
  const sites = migratedStore.listSitesPublic();
  assert.equal(sites.length, 1);
  assert.equal(sites[0].id, "tpl-1");
  assert.equal(sites[0].name, "Legacy Tpl");
  assert.equal(migratedStore.getSitePrivate("tpl-1").authSecret, "migrated-secret");
});

test("monitor icon defaults to auto, accepts codex/claude/antigravity, and rejects unknown values", (t) => {
  const { store } = setupContext(t);
  const created = store.create({ name: "Claude Team" });
  assert.equal(created.icon, "auto");

  for (const icon of ["codex", "claude", "antigravity", "auto"]) {
    const updated = store.update(created.id, { ...created, icon }).monitor;
    assert.equal(updated.icon, icon);
  }
  assert.throws(() => store.update(created.id, { ...created, icon: "grok" }), /icon must be/);
});

test("duplicate site creation is blocked, legacy sites extract & deduplicate, and mergeDuplicateSites cleans up", (t) => {
  const { database, secretBox, store } = setupContext(t);
  const s1 = store.createSite({
    name: "Node 1",
    provider: "sub2api",
    baseUrl: "https://dup.example.test",
    authType: "apiKey",
    authSecret: "same-secret",
  });
  assert.throws(() => store.createSite({
    name: "Node 1 Clone",
    provider: "sub2api",
    baseUrl: "https://dup.example.test",
    authType: "apiKey",
    authSecret: "same-secret",
  }), /已存在配置完全相同的站点/);

  // Create two legacy inline monitors sharing identical connection
  const m1 = store.create({
    name: "Legacy A",
    provider: "sub2api",
    baseUrl: "https://legacy-shared.test",
    authType: "apiKey",
    authSecret: "shared-inline-secret",
    sourceAccountId: 1,
  });
  const m2 = store.create({
    name: "Legacy B",
    provider: "sub2api",
    baseUrl: "https://legacy-shared.test",
    authType: "apiKey",
    authSecret: "shared-inline-secret",
    sourceAccountId: 2,
  });

  const extracted = store.extractAllLegacySites();
  assert.equal(extracted.createdCount, 1);
  assert.equal(extracted.boundMonitorCount, 2);
  const pub1 = store.getPublic(m1.id);
  const pub2 = store.getPublic(m2.id);
  assert.ok(pub1.siteId);
  assert.equal(pub1.siteId, pub2.siteId);
  assert.equal(store.getPrivate(m1.id).authSecret, "shared-inline-secret");

  // Simulate two duplicate site records in DB (e.g. from legacy templates) and merge them
  const dupId = "dup-site-id";
  database.saveSite({
    id: dupId,
    name: "Duplicate Node",
    provider: "sub2api",
    baseUrl: "https://dup.example.test",
    authType: "apiKey",
    authSecretCipher: secretBox.encrypt("same-secret"),
    note: "kept note",
  });
  const m3 = store.create({ name: "Bound To Dup", siteId: dupId, sourceAccountId: 3 });
  assert.equal(store.listSitesPublic().filter((s) => s.duplicateGroup !== null).length, 2);

  const merged = store.mergeDuplicateSites();
  assert.equal(merged.mergedGroups, 1);
  assert.equal(merged.removedCount, 1);
  assert.ok(store.getPublic(m3.id).siteId);
  assert.equal(store.listSitesPublic().some((s) => s.duplicateGroup !== null), false);
  assert.ok(s1.id);
});

test("extractLegacyNotificationChannels deduplicates inline configs, clears legacy flags, and mergeDuplicateNotificationChannels cleans duplicates", (t) => {
  const { store } = setupContext(t);
  const m1 = store.create({
    name: "Mon 1",
    notifyEnabled: true,
    notifyTelegramEnabled: true,
    telegramBotToken: "shared-tg-tok",
    telegramChatId: "1001",
    notifyBarkEnabled: true,
    barkKey: "shared-bark-key",
    barkServer: "https://bark.test",
  });
  const m2 = store.create({
    name: "Mon 2",
    notifyEnabled: true,
    notifyTelegramEnabled: true,
    telegramBotToken: "shared-tg-tok",
    telegramChatId: "1001",
    notifyEmailEnabled: false,
    emailSmtpHost: "smtp.test",
    emailSmtpPort: 465,
    emailSmtpUser: "bot",
    emailSmtpPass: "mail-pass",
    emailFrom: "bot@test",
    emailTo: "admin@test",
  });

  assert.equal(store.getPublic(m1.id).hasLegacyInlineNotify, true);
  assert.equal(store.getPublic(m2.id).hasLegacyInlineNotify, true);

  const res = store.extractLegacyNotificationChannels();
  // 3 unique channels: shared TG, Bark, Email
  assert.equal(res.createdCount, 3);
  assert.equal(res.updatedMonitorCount, 2);

  const pub1 = store.getPublic(m1.id);
  const pub2 = store.getPublic(m2.id);
  assert.equal(pub1.hasLegacyInlineNotify, false);
  assert.equal(pub2.hasLegacyInlineNotify, false);
  // m1 had TG + Bark enabled -> 2 bound channels
  assert.equal(pub1.notificationChannelIds.length, 2);
  // m2 only had TG enabled (Email had notifyEmailEnabled: false) -> 1 bound channel sharing same TG channel ID
  assert.equal(pub2.notificationChannelIds.length, 1);
  assert.equal(pub1.notificationChannelIds[0], pub2.notificationChannelIds[0]);

  // Legacy fields cleared so notifier will never send twice
  const priv1 = store.getPrivate(m1.id);
  assert.equal(priv1.notifyTelegramEnabled, false);
  assert.equal(priv1.telegramBotToken, "");
  assert.equal(priv1.notificationChannels.length, 2);

  // Create an explicit duplicate channel and merge
  const dupCh = store.createNotificationChannel({
    name: "Dup TG",
    type: "telegram",
    config: { botToken: "shared-tg-tok", chatId: "1001" },
  });
  store.update(m2.id, { ...pub2, notificationChannelIds: [dupCh.id] });
  assert.equal(store.listNotificationChannelsPublic().filter((c) => c.duplicateGroup !== null).length, 2);

  const merged = store.mergeDuplicateNotificationChannels();
  assert.equal(merged.mergedGroups, 1);
  assert.equal(merged.removedCount, 1);
  assert.equal(store.listNotificationChannelsPublic().some((c) => c.duplicateGroup !== null), false);
  assert.equal(store.getPublic(m2.id).notificationChannelIds.length, 1);
});
