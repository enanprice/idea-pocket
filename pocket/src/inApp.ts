// Which app's built-in browser we're inside, if any. Those browsers can't add Twiceover to the Home Screen.
const APPS: [RegExp, string][] = [
  [/musical_ly|BytedanceWebview|TikTok|trill_/i, "TikTok"],
  [/Instagram/, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS/, "Facebook"],
  [/Snapchat/i, "Snapchat"],
  [/LinkedInApp/, "LinkedIn"],
  [/Pinterest/i, "Pinterest"],
  [/Twitter/i, "X"],
  [/\bLine\//, "LINE"],
];

export function inAppBrowser(ua: string): string | null {
  for (const [re, name] of APPS) if (re.test(ua)) return name;
  return null;
}
