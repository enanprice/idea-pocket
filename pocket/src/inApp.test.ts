import { expect, test } from "vitest";
import { inAppBrowser } from "./inApp";

const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const base = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

test("plain Safari and Chrome are not in-app browsers", () => {
  expect(inAppBrowser(safari)).toBeNull();
  expect(inAppBrowser(base + " CriOS/120.0 Safari/604.1")).toBeNull();
});

test("spots TikTok, Instagram and Facebook", () => {
  expect(inAppBrowser(base + " musical_ly_32.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en BytedanceWebview/d8a21c6")).toBe("TikTok");
  expect(inAppBrowser(base + " Instagram 312.0.0.32.112 (iPhone15,2; iOS 18_0; en_GB)")).toBe("Instagram");
  expect(inAppBrowser(base + " [FBAN/FBIOS;FBAV/450.0.0.38.108;FBBV/123]")).toBe("Facebook");
});
