const deviceKey = required("BARK_DEVICE_KEY");
const server = (process.env.BARK_SERVER || "https://api.day.app").replace(/\/$/, "");
const appName = process.env.APP_DISPLAY_NAME?.trim() || "My App";
const group = process.env.BARK_GROUP?.trim() || appName;
const locale = process.env.ALERT_LOCALE?.trim() === "zh-CN" ? "zh-CN" : "en";

const response = await fetch(`${server}/${encodeURIComponent(deviceKey)}`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json; charset=utf-8",
  },
  body: JSON.stringify({
    title: locale === "zh-CN" ? `${appName} · Bark 测试` : `${appName} · Bark test`,
    body: locale === "zh-CN"
      ? "本地测试推送。Worker 只会在 production 事件写入 D1 后推这一类消息。"
      : "Local test push. The Worker sends this kind of alert only after a production event is stored in D1.",
    group,
    level: "active",
  }),
});

const detail = await response.text();
if (!response.ok) {
  throw new Error(`Bark responded ${response.status}: ${detail}`);
}
console.log(detail || "Bark accepted the test alert.");

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}
