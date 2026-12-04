const FIRST_NAME_PREFIXES = new Set([
  "dr",
  "prof",
  "professor",
  "mr",
  "mrs",
  "ms",
  "miss",
  "sir",
]);

// Strip emojis, pictographs, and non-name symbols while keeping letters, spaces, hyphens, apostrophes
const EMOJI_AND_SYMBOLS_RE =
  /[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f★☆✓✔✕✖✗✘•·|@#$%^&*_=+~`<>{}[\]\\/()""''«»„‟]/gu;

/**
 * Clean a person's first name according to Roister rules:
 * - Strip leading prefixes: Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Sir (with or without period).
 * - Remove emojis and other symbols.
 * - If a prefix or symbol was removed and more than one word remains, keep only the first word.
 *   (e.g. "Dr. Mary Ann" -> "Mary", "Jane Smith" -> "Jane Smith")
 */
export function cleanFirstName(rawName: string | null | undefined): string {
  if (!rawName) return "";
  let value = rawName.trim();
  if (!value) return "";

  let modified = false;

  // Remove emojis and symbols
  const withoutSymbols = value.replace(EMOJI_AND_SYMBOLS_RE, " ").replace(/\s+/g, " ").trim();
  if (withoutSymbols !== value) {
    modified = true;
    value = withoutSymbols;
  }

  // Remove leading title prefixes (possibly multiple, e.g. "Dr. Prof. Jane")
  let words = value.split(/\s+/).filter(Boolean);
  while (words.length > 0) {
    const normalized = words[0].replace(/\.+$/, "").toLowerCase();
    if (FIRST_NAME_PREFIXES.has(normalized)) {
      words.shift();
      modified = true;
    } else {
      break;
    }
  }

  // Strip stray leading/trailing punctuation on remaining words
  words = words
    .map((w) => w.replace(/^[,.:;!?-]+|[,.:;!?-]+$/g, ""))
    .filter(Boolean);

  if (words.length === 0) return "";

  if (modified && words.length > 1) {
    return words[0];
  }

  return words.join(" ");
}

// Ordered longest-first so multi-word suffixes match before single-word ones
const COMPANY_SUFFIXES = [
  "pte ltd",
  "pvt ltd",
  "co ltd",
  "pty ltd",
  "inc",
  "incorporated",
  "llc",
  "llp",
  "lp",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "gmbh",
  "plc",
  "sarl",
  "sas",
  "bv",
  "nv",
  "ag",
  "kg",
  "sa",
  "sl",
  "srl",
  "spa",
  "ab",
  "oy",
  "as",
  "a/s",
  "aps",
  "co",
  "company",
];

function buildSuffixRegex(): RegExp {
  // Allow optional dots between/after letters (e.g., P.T.E. L.T.D., Co., Ltd., Inc.)
  const patterns = COMPANY_SUFFIXES.map((s) => {
    const parts = s.split(/\s+/).map((word) =>
      word
        .split("")
        .map((ch) => `${ch.replace("/", "\\/")}\\.?`)
        .join("")
    );
    return parts.join("[\\s,]*");
  });
  return new RegExp(`(?:[\\s,]+)(?:${patterns.join("|")})\\s*$`, "i");
}

const SUFFIX_RE = buildSuffixRegex();

function stripCompanySuffixes(input: string): string {
  let prev = "";
  let curr = input.trim();
  while (curr !== prev) {
    prev = curr;
    curr = curr.replace(SUFFIX_RE, "").replace(/[,\s]+$/, "").trim();
  }
  return curr;
}

/**
 * Clean a company name:
 * - Remove extra headlines (e.g., " - Powered by AI", " | Leading ...")
 * - Handle parenthetical full names like "TFWW, Inc (TForce Worldwide)" -> "TForce Worldwide"
 * - Remove emojis/symbols
 * - Remove legal suffixes (Ltd, Pte Ltd, Co Ltd, Inc, LLP, LLC, Corp, etc.) with commas/periods
 */
export function cleanCompanyName(rawName: string | null | undefined): string {
  if (!rawName) return "";
  let value = rawName.trim();
  if (!value) return "";

  // Remove emojis first
  value = value
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

  // Handle parenthetical full name when prefix is an acronym/short form, e.g. "TFWW, Inc (TForce Worldwide)"
  const parenMatch = value.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const beforeParen = stripCompanySuffixes(parenMatch[1]);
    const insideParen = parenMatch[2].trim();
    const isBeforeAcronym =
      beforeParen.length <= 6 && /^[A-Z0-9.&-]+$/i.test(beforeParen);
    const isInsideSubstantial = insideParen.split(/\s+/).length >= 2 || insideParen.length > beforeParen.length;

    if (isBeforeAcronym && isInsideSubstantial) {
      value = insideParen;
    } else if (/^(inc|llc|ltd|corp|pty|pte)/i.test(insideParen)) {
      value = beforeParen;
    } else {
      // Remove trailing parenthetical descriptor/tagline if it looks like a country/tagline
      value = beforeParen;
    }
  }

  // Remove extra headlines separated by " - ", " – ", " — ", " | ", ": "
  const headlineMatch = value.match(/^(.+?)\s+(?:-|–|—|\|)\s+(.+)$/);
  if (headlineMatch) {
    const left = headlineMatch[1].trim();
    if (left.length >= 2) {
      value = left;
    }
  }

  // Strip legal suffixes repeatedly
  value = stripCompanySuffixes(value);

  return value.replace(/\s+/g, " ").trim();
}
