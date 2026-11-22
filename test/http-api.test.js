import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { generateTotpCode } from "../src/server/auth.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function freePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function waitForServer(url, child) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for test server");
}

test("public monitoring stays anonymous and sanitized while management requires login", async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "submonitor-http-"));
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(projectRoot, "src/server/index.js")], {
    cwd: projectRoot,
    env: {
      ...process.env,
      SUBMONITOR_HOST: "127.0.0.1",
      SUBMONITOR_PORT: String(port),
      SUBMONITOR_DATA_DIR: directory,
      SUBMONITOR_MASTER_KEY: "http-test-master-key-with-32-characters",
      SUBMONITOR_ADMIN_PASSWORD: "http-test-password",
    },
    stdio: "ignore",
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
    rmSync(directory, { recursive: true, force: true });
  });
  await waitForServer(baseUrl, child);

  const anonymous = await fetch(`${baseUrl}/api/public/dashboard`);
  assert.equal(anonymous.status, 200);
  assert.deepEqual((await anonymous.json()).data.monitors, []);
  assert.equal((await fetch(`${baseUrl}/api/dashboard`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/monitors/missing/subscribers`)).status, 401);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ password: "http-test-password" }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";", 1)[0];
  const twoFactorStatus = await fetch(`${baseUrl}/api/auth/2fa`, { headers: { Cookie: cookie } }).then((response) => response.json());
  assert.deepEqual(twoFactorStatus.data, { enabled: false, pending: false });
  const setup = await fetch(`${baseUrl}/api/auth/2fa/setup`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: baseUrl },
  }).then((response) => response.json());
  assert.equal(setup.ok, true);
  const totpCode = generateTotpCode(setup.data.secret);
  const enabled = await fetch(`${baseUrl}/api/auth/2fa/enable`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
    body: JSON.stringify({ code: totpCode }),
  }).then((response) => response.json());
  assert.deepEqual(enabled.data, { enabled: true, pending: false });
  await fetch(`${baseUrl}/api/auth/logout`, { method: "POST", headers: { Cookie: cookie, Origin: baseUrl } });
  const challenge = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ password: "http-test-password" }),
  });
  assert.equal(challenge.status, 401);
  assert.equal((await challenge.json()).error.code, "TWO_FACTOR_REQUIRED");
  const secondFactorLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ password: "http-test-password", totp: generateTotpCode(setup.data.secret) }),
  });
  assert.equal(secondFactorLogin.status, 200);
  const secondFactorCookie = secondFactorLogin.headers.get("set-cookie").split(";", 1)[0];
  let primaryMonitorId = null;
  for (const name of ["Primary Codex", "Backup Codex"]) {
    const options = name === "Primary Codex"
      ? {
        baseUrl: "https://sub2api.example.test",
        sourceAccountId: 22,
        authSecret: "test-api-key",
        enabled: true,
        subscriptionGroupMode: "auto",
        publicSubscriberPreviewEnabled: false,
      }
      : {};
    const created = await fetch(`${baseUrl}/api/monitors`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: secondFactorCookie, Origin: baseUrl },
      body: JSON.stringify({ name, ...options }),
    });
    assert.equal(created.status, 201);
    if (!primaryMonitorId) primaryMonitorId = (await created.json()).data.id;
  }

  const notifyTest = await fetch(`${baseUrl}/api/monitors/${primaryMonitorId}/notify-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: secondFactorCookie, Origin: baseUrl },
    body: JSON.stringify({ channel: "telegram" }),
  });
  assert.equal(notifyTest.status, 400);

  const publicPayload = await fetch(`${baseUrl}/api/public/dashboard`).then((response) => response.json());
  assert.equal(publicPayload.data.monitors.length, 1);
  assert.equal(publicPayload.data.monitors[0].publicSubscriberPreviewEnabled, false);
  const publicSubscribers = await fetch(`${baseUrl}/api/public/monitors/${publicPayload.data.monitors[0].id}/subscribers`);
  assert.equal(publicSubscribers.status, 200);
  assert.equal((await publicSubscribers.json()).data.enabled, false);
  const serialized = JSON.stringify(publicPayload);
  for (const sensitiveField of ["baseUrl", "authSecret", "authSecretCipher", "telegramBotTokenCipher", "barkKeyCipher", "emailSmtpPassCipher", "targetAccountIds", "subscriptionGroupIds", "siteName", "siteId", "notificationChannelIds"]) {
    assert.equal(serialized.includes(sensitiveField), false, `${sensitiveField} leaked into public dashboard`);
  }

  const admin = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: secondFactorCookie } });
  assert.equal(admin.status, 200);
  const adminPayload = await admin.json();
  assert.equal(adminPayload.data.monitors.length, 2);
  assert.ok(Array.isArray(adminPayload.data.sites));
  assert.ok(Array.isArray(adminPayload.data.notificationChannels));
  const disabledMonitor = adminPayload.data.monitors.find((monitor) => monitor.enabled === false);
  assert.ok(disabledMonitor);
  assert.equal((await fetch(`${baseUrl}/api/public/monitors/${disabledMonitor.id}/subscribers`)).status, 404);

  // Sites & notification channels require authentication
  assert.equal((await fetch(`${baseUrl}/api/sites`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/notification-channels`)).status, 401);

  // Extract site from Primary Codex
  const extracted = await fetch(`${baseUrl}/api/monitors/${primaryMonitorId}/extract-site`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: secondFactorCookie, Origin: baseUrl },
    body: JSON.stringify({ name: "Extracted Site" }),
  });
  assert.equal(extracted.status, 200);
  const extractedJson = await extracted.json();
  assert.equal(extractedJson.data.site.name, "Extracted Site");
  assert.equal(extractedJson.data.monitor.siteId, extractedJson.data.site.id);

  // Create notification channel and bind to monitor
  const createdChannel = await fetch(`${baseUrl}/api/notification-channels`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: secondFactorCookie, Origin: baseUrl },
    body: JSON.stringify({
      name: "Webhook Alert",
      type: "webhook",
      events: ["reset"],
      config: { url: "https://hook.example.test/submonitor", format: "json", secret: "wh-sec" },
    }),
  });
  assert.equal(createdChannel.status, 201);
  const channelId = (await createdChannel.json()).data.id;

  // Toggle enabled via PATCH
  const toggledOff = await fetch(`${baseUrl}/api/monitors/${primaryMonitorId}/enabled`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: secondFactorCookie, Origin: baseUrl },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(toggledOff.status, 200);
  assert.equal((await toggledOff.json()).data.enabled, false);

  const delChannel = await fetch(`${baseUrl}/api/notification-channels/${channelId}`, {
    method: "DELETE",
    headers: { Cookie: secondFactorCookie, Origin: baseUrl },
  });
  assert.equal(delChannel.status, 200);
});
