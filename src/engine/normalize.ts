// Statement descriptor → merchant key and display name, plus the check that
// stops the AI from inventing merchant names.

export interface ServiceDef {
  id: string;
  name: string;
  pattern: RegExp;
  category: string;
  /** A plan the whole household usually shares, so it starts owned by "Everyone". */
  household: boolean;
  /** Known for free or cheap trials that turn paid. */
  trialProne: boolean;
}

const S = (
  id: string,
  name: string,
  pattern: RegExp,
  category: string,
  household: boolean,
  trialProne = false,
): ServiceDef => ({ id, name, pattern, category, household, trialProne });

/** Order matters: more specific patterns come first. */
export const SERVICES: ServiceDef[] = [
  S("youtube-tv", "YouTube TV", /YOUTUBE ?TV/u, "streaming", true, true),
  S("youtube-premium", "YouTube Premium", /YOUTUBE ?PREMIUM|YOUTUBEPREMIUM|YOUTUBE ?MUSIC|GOOGLE ?\*? ?YOUTUBE/u, "streaming", false, true),
  S("netflix", "Netflix", /NETFLIX/u, "streaming", true),
  S("hulu", "Hulu", /HULU/u, "streaming", true, true),
  S("disney-plus", "Disney+", /DISNEY ?(PLUS|\+)|DISNEYPLUS/u, "streaming", true, true),
  S("max", "Max", /\bHBO ?MAX\b|\bMAX\.COM\b/u, "streaming", true),
  S("paramount-plus", "Paramount+", /PARAMOUNT/u, "streaming", true, true),
  S("peacock", "Peacock", /PEACOCK/u, "streaming", true, true),
  S("apple-tv", "Apple TV+", /APPLE ?TV/u, "streaming", true, true),
  S("apple-music", "Apple Music", /APPLE ?MUSIC/u, "music", false, true),
  S("apple-one", "Apple One", /APPLE ?ONE\b/u, "cloud", true),
  S("icloud", "iCloud+", /ICLOUD/u, "cloud", false),
  S("spotify", "Spotify", /SPOTIFY/u, "music", false, true),
  S("amazon-prime", "Amazon Prime", /AMAZON PRIME|AMZN PRIME|PRIME VIDEO|PRIME MEMBERSHIP/u, "shopping", true, true),
  S("audible", "Audible", /AUDIBLE/u, "books", false, true),
  S("kindle-unlimited", "Kindle Unlimited", /KINDLE ?(UNLTD|UNLIMITED)/u, "books", false, true),
  S("xbox", "Xbox Game Pass", /XBOX/u, "gaming", false),
  S("playstation", "PlayStation Plus", /PLAYSTATION|\bPSN\b/u, "gaming", false),
  S("nintendo", "Nintendo Switch Online", /NINTENDO/u, "gaming", false),
  S("microsoft-365", "Microsoft 365", /MICROSOFT ?365|MSFT ?\*? ?365|OFFICE ?365/u, "software", true),
  S("google-one", "Google One", /GOOGLE ?ONE\b/u, "cloud", true),
  S("dropbox", "Dropbox", /DROPBOX/u, "cloud", false),
  S("adobe", "Adobe Creative Cloud", /ADOBE/u, "software", false, true),
  S("canva", "Canva", /CANVA\b/u, "software", false, true),
  S("chatgpt", "ChatGPT Plus", /CHATGPT|OPENAI/u, "ai", false),
  S("claude", "Claude Pro", /ANTHROPIC|CLAUDE\.AI/u, "ai", false),
  S("duolingo", "Duolingo", /DUOLINGO/u, "learning", false, true),
  S("headspace", "Headspace", /HEADSPACE/u, "wellbeing", false, true),
  S("calm", "Calm", /\bCALM(\.COM| APP)?\b/u, "wellbeing", false, true),
  S("peloton", "Peloton", /PELOTON/u, "fitness", false, true),
  S("planet-fitness", "Planet Fitness", /PLANET ?FITNESS|\bPF CLUB/u, "fitness", false),
  S("strava", "Strava", /STRAVA/u, "fitness", false, true),
  S("hellofresh", "HelloFresh", /HELLO ?FRESH/u, "meal kit", true, true),
  S("blue-apron", "Blue Apron", /BLUE ?APRON/u, "meal kit", true, true),
  S("factor", "Factor", /FACTOR ?75|FACTOR MEALS/u, "meal kit", true, true),
  S("nytimes", "The New York Times", /NYTIMES|NY ?TIMES|NEW YORK TIMES/u, "news", false, true),
  S("wsj", "The Wall Street Journal", /\bWSJ\b|WALL STREET JOURNAL|DOW JONES/u, "news", false, true),
  S("washington-post", "The Washington Post", /WASHINGTON ?POST|\bWAPO\b/u, "news", false, true),
  S("patreon", "Patreon", /PATREON/u, "creators", false),
  S("twitch", "Twitch", /TWITCH/u, "creators", false),
  S("crunchyroll", "Crunchyroll", /CRUNCHYROLL/u, "streaming", false, true),
  S("dashpass", "DoorDash DashPass", /DASHPASS/u, "delivery", true, true),
  S("uber-one", "Uber One", /UBER ?ONE\b/u, "delivery", false, true),
  S("instacart-plus", "Instacart+", /INSTACART ?(\+|PLUS|MEMBERSHIP)/u, "delivery", true, true),
  S("walmart-plus", "Walmart+", /WALMART ?(\+|PLUS)|WMT ?PLUS/u, "shopping", true, true),
  S("costco", "Costco membership", /COSTCO.*MEMBER/u, "shopping", true),
  S("linkedin", "LinkedIn Premium", /LINKEDIN/u, "career", false, true),
  S("grammarly", "Grammarly", /GRAMMARLY/u, "software", false, true),
  S("1password", "1Password", /1PASSWORD/u, "software", false, true),
  S("nordvpn", "NordVPN", /NORD ?VPN/u, "software", false),
  S("siriusxm", "SiriusXM", /SIRIUS ?XM/u, "music", true, true),
];

/** Payment processors: never accepted as a merchant name. */
export const PROCESSORS = ["PAYPAL", "APPLE", "GOOGLE", "AMAZON", "AMZN", "SQUARE", "STRIPE", "VENMO", "KLARNA", "AFFIRM"];

const PREFIX_RE =
  /^(SP|SQ|TST|PAYPAL|PP|PY|IC|GOOGLE|APL|APPLE|AMZN|AMAZON|POS|ACH|DBT|CHECKCARD|PURCHASE|RECURRING|DEBIT CARD PURCHASE)\s*\*\s*/u;

/** Uppercase descriptor with processor prefixes, codes, numbers and URLs removed. */
export function cleanDescriptor(raw: string): string {
  let s = raw.toUpperCase().replace(/\s+/gu, " ").trim();
  for (let i = 0; i < 2; i++) s = s.replace(PREFIX_RE, "");
  s = s
    .replace(/\*[A-Z0-9]*\d[A-Z0-9]*/gu, " ") // *2K4L71 order codes
    .replace(/\*/gu, " ")
    .replace(/\S*\/\S*/gu, " ") // AMZN.COM/BILL, G.CO/HELPPAY#
    .replace(/\b\d{3}[-. ]?\d{3}[-. ]?\d{4}\b/gu, " ") // phone numbers
    .replace(/#\s*\d+/gu, " ") // store numbers
    .replace(/\b\d{3,}\b/gu, " ")
    .replace(/\bWWW\./gu, "")
    .replace(/\.(COM|NET|ORG|CO|IO|TV)\b/gu, "")
    .replace(/[^A-Z0-9&+' ]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const tokens = s.split(" ");
  // Drop a trailing US state code ("... LOS GATOS CA") when something meaningful remains.
  if (tokens.length >= 3 && /^[A-Z]{2}$/u.test(tokens[tokens.length - 1]!)) tokens.pop();
  return tokens.join(" ").trim();
}

export interface MerchantInfo {
  key: string;
  displayName: string;
  category: string;
  household: boolean;
  trialProne: boolean;
  fromDictionary: boolean;
  /** The descriptor names only a payment processor, so the real merchant is unknown. */
  processorOnly: boolean;
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(" ")
    .map((w) => (w.length <= 2 && w !== "tv" ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/^./u, (c) => c.toUpperCase());
}

export function lookupService(raw: string): ServiceDef | null {
  const up = raw.toUpperCase();
  return SERVICES.find((s) => s.pattern.test(up)) ?? null;
}

export function identifyMerchant(raw: string): MerchantInfo {
  const svc = lookupService(raw);
  if (svc) {
    return {
      key: svc.id,
      displayName: svc.name,
      category: svc.category,
      household: svc.household,
      trialProne: svc.trialProne,
      fromDictionary: true,
      processorOnly: false,
    };
  }
  const cleaned = cleanDescriptor(raw);
  const words = cleaned.split(" ").filter(Boolean);
  const processor = PROCESSORS.find((p) => raw.toUpperCase().replace(/\s+/gu, "").startsWith(p));
  if (words.length === 0 || words.every((w) => PROCESSORS.includes(w))) {
    const via = processor ? titleCase(processor) : "card";
    return {
      key: `unknown-via-${(processor ?? "card").toLowerCase()}`,
      displayName: `Unknown (via ${via})`,
      category: "other",
      household: false,
      trialProne: false,
      fromDictionary: false,
      processorOnly: true,
    };
  }
  // Keep at most the first 4 words: trailing words are usually city names.
  const keyWords = words.slice(0, 4);
  return {
    key: keyWords.join("-").toLowerCase().replace(/[^a-z0-9+&-]/gu, ""),
    displayName: titleCase(keyWords.join(" ")),
    category: "other",
    household: false,
    trialProne: false,
    fromDictionary: false,
    processorOnly: false,
  };
}

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/gu, "");

/**
 * Accept a merchant name the AI proposed only if its evidence quote appears in the
 * statement line and every word of the name is spelled out in that quote.
 */
export function validateProposedName(
  descriptorRaw: string,
  proposedName: string,
  evidenceQuote: string,
): { ok: true; name: string } | { ok: false; reason: string } {
  const name = proposedName.trim().replace(/\s+/gu, " ");
  const quote = evidenceQuote.trim().replace(/\s+/gu, " ").toUpperCase();
  const line = descriptorRaw.trim().replace(/\s+/gu, " ").toUpperCase();
  if (name.length === 0 || name.length > 40) return { ok: false, reason: "The name must be 1 to 40 characters." };
  if (/https?:|www\.|@|\.com\b|\d{3}[-. ]?\d{3}[-. ]?\d{4}/iu.test(name)) {
    return { ok: false, reason: "A merchant name can't contain a link, an email address or a phone number." };
  }
  if (quote.length < 3) return { ok: false, reason: "The evidence quote is too short." };
  if (!line.includes(quote)) return { ok: false, reason: `The quote "${evidenceQuote}" isn't in the statement line "${descriptorRaw}".` };
  const words = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/u)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return { ok: false, reason: "The name has no letters to check." };
  if (words.every((w) => PROCESSORS.includes(w))) {
    return { ok: false, reason: `${name} is a payment processor, not the merchant.` };
  }
  const q = compact(quote);
  const missing = words.filter((w) => !q.includes(w));
  if (missing.length) return { ok: false, reason: `These words aren't in the quote: ${missing.join(", ")}.` };
  return { ok: true, name };
}
