import type { AlertLocale } from "./notifyPolicy";

// ISO 3166-1 alpha-3 codes Apple uses on App Store storefronts.
const storefronts: Record<string, { en: string; zh: string }> = {
  ARE: { en: "United Arab Emirates", zh: "阿联酋" },
  ARG: { en: "Argentina", zh: "阿根廷" },
  AUS: { en: "Australia", zh: "澳大利亚" },
  AUT: { en: "Austria", zh: "奥地利" },
  BEL: { en: "Belgium", zh: "比利时" },
  BGR: { en: "Bulgaria", zh: "保加利亚" },
  BRA: { en: "Brazil", zh: "巴西" },
  CAN: { en: "Canada", zh: "加拿大" },
  CHE: { en: "Switzerland", zh: "瑞士" },
  CHL: { en: "Chile", zh: "智利" },
  CHN: { en: "China mainland", zh: "中国大陆" },
  COL: { en: "Colombia", zh: "哥伦比亚" },
  CZE: { en: "Czechia", zh: "捷克" },
  DEU: { en: "Germany", zh: "德国" },
  DNK: { en: "Denmark", zh: "丹麦" },
  EGY: { en: "Egypt", zh: "埃及" },
  ESP: { en: "Spain", zh: "西班牙" },
  FIN: { en: "Finland", zh: "芬兰" },
  FRA: { en: "France", zh: "法国" },
  GBR: { en: "United Kingdom", zh: "英国" },
  GRC: { en: "Greece", zh: "希腊" },
  HKG: { en: "Hong Kong", zh: "香港" },
  HUN: { en: "Hungary", zh: "匈牙利" },
  IDN: { en: "Indonesia", zh: "印度尼西亚" },
  IND: { en: "India", zh: "印度" },
  IRL: { en: "Ireland", zh: "爱尔兰" },
  ISR: { en: "Israel", zh: "以色列" },
  ITA: { en: "Italy", zh: "意大利" },
  JPN: { en: "Japan", zh: "日本" },
  KOR: { en: "South Korea", zh: "韩国" },
  KWT: { en: "Kuwait", zh: "科威特" },
  MAC: { en: "Macao", zh: "澳门" },
  MEX: { en: "Mexico", zh: "墨西哥" },
  MYS: { en: "Malaysia", zh: "马来西亚" },
  NLD: { en: "Netherlands", zh: "荷兰" },
  NOR: { en: "Norway", zh: "挪威" },
  NZL: { en: "New Zealand", zh: "新西兰" },
  PHL: { en: "Philippines", zh: "菲律宾" },
  POL: { en: "Poland", zh: "波兰" },
  PRT: { en: "Portugal", zh: "葡萄牙" },
  QAT: { en: "Qatar", zh: "卡塔尔" },
  ROU: { en: "Romania", zh: "罗马尼亚" },
  RUS: { en: "Russia", zh: "俄罗斯" },
  SAU: { en: "Saudi Arabia", zh: "沙特阿拉伯" },
  SGP: { en: "Singapore", zh: "新加坡" },
  SWE: { en: "Sweden", zh: "瑞典" },
  THA: { en: "Thailand", zh: "泰国" },
  TUR: { en: "Turkey", zh: "土耳其" },
  TWN: { en: "Taiwan", zh: "台湾" },
  UKR: { en: "Ukraine", zh: "乌克兰" },
  USA: { en: "United States", zh: "美国" },
  VNM: { en: "Vietnam", zh: "越南" },
  ZAF: { en: "South Africa", zh: "南非" },
};

export function storefrontLabel(
  storefront: string | undefined,
  locale: AlertLocale = "en"
): string | undefined {
  if (!storefront) {
    return undefined;
  }
  const code = storefront.toUpperCase();
  const names = storefronts[code];
  if (!names) {
    return locale === "zh-CN" ? `商店 ${code}` : `Store ${code}`;
  }
  const name = locale === "zh-CN" ? names.zh : names.en;
  return locale === "zh-CN" ? `商店 ${name} · ${code}` : `Store ${name} · ${code}`;
}
