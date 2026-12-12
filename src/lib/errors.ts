// What to tell a person when something fails. Lumen's own messages (and the account errors,
// which the server writes for people) are kept; anything that reads like a program talking
// (a TypeError, a database message, a status code) becomes a plain sentence.

const TECHNICAL = /TypeError|ReferenceError|SyntaxError|undefined|null\b|SQLITE|sqlite|JSON|Unexpected token|Cannot read|is not a function|\bat \S+:\d+|status \d{3}|\b[45]\d\d\b|ECONN|ENOTFOUND|AbortError|Exception|errno|native module/i;
const OFFLINE = /Network request failed|Failed to fetch|NetworkError|network|timed? ?out|ENOTFOUND|ECONNREFUSED|Unable to resolve host/i;

export function friendlyError(e: unknown): string {
  const text = (e instanceof Error ? e.message : typeof e === "string" ? e : "").replace(/^Error: /, "").trim();
  if (OFFLINE.test(text)) return "Lumen couldn't reach the internet. Check your connection and try again.";
  if (!text || TECHNICAL.test(text)) return "Something went wrong. Please try again.";
  return text;
}
