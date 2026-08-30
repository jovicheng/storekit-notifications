export interface BarkEnv {
  BARK_DEVICE_KEY?: string;
  BARK_SERVER?: string;
  BARK_GROUP?: string;
  APP_DISPLAY_NAME?: string;
}

export async function sendBarkAlert(
  env: BarkEnv,
  alert: { title: string; body: string }
): Promise<void> {
  const deviceKey = env.BARK_DEVICE_KEY?.trim();
  if (!deviceKey) {
    console.warn("Skipped Bark alert because BARK_DEVICE_KEY is not set");
    return;
  }

  const server = (env.BARK_SERVER?.trim() || "https://api.day.app").replace(/\/$/, "");
  const group = env.BARK_GROUP?.trim() || env.APP_DISPLAY_NAME?.trim() || "My App";
  const response = await fetch(`${server}/${encodeURIComponent(deviceKey)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({
      title: alert.title,
      body: alert.body,
      group,
      level: "active",
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Bark responded ${response.status}${detail ? `: ${detail}` : ""}`);
  }
}
