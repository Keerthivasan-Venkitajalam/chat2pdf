import type { Block, Conversation } from './types';

// Hides credentials people paste into chats (mostly coding chats) before the file is written.
// Only shapes that are almost never anything else are matched, so ordinary text and code survive:
// provider key formats with their fixed prefixes, private key blocks, JSON web tokens, the
// password in a connection URL, and quoted values assigned to names like `password` or `api_key`.

export const HIDDEN = '[hidden secret]';

const PATTERNS: RegExp[] = [
  // PEM private keys (RSA, EC, OpenSSH, PKCS#8, encrypted).
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )*PRIVATE KEY-----/g,
  // OpenAI (sk-, sk-proj-, sk-svcacct-, sk-admin-) and Anthropic (sk-ant-) keys.
  // A real key always has digits; this keeps names like sk-learn-compatible-estimators.
  /\bsk-(?:ant-|proj-|svcacct-|admin-)?(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/g,
  // Stripe secret and restricted keys.
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g,
  // GitHub tokens.
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  // GitLab personal access tokens.
  /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  // AWS access key IDs.
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  // Google API keys.
  /\bAIza[A-Za-z0-9_-]{35}\b/g,
  // Slack tokens.
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  // Hugging Face tokens.
  /\bhf_[A-Za-z0-9]{30,}\b/g,
  // Groq, Replicate, xAI keys.
  /\bgsk_[A-Za-z0-9]{40,}\b/g,
  /\br8_[A-Za-z0-9]{30,}\b/g,
  /\bxai-[A-Za-z0-9]{40,}\b/g,
  // SendGrid keys.
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  // JSON web tokens (header and payload are base64url JSON, so both start with eyJ).
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

/** `scheme://user:password@host`: keeps everything but the password. */
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@/]{3,})(@)/gi;

/** `password = "…"`, `"api_key": "…"`, `client_secret='…'`: keeps the name and the quotes. */
const ASSIGNED =
  /((?:\b|_)(?:pass(?:word|wd)?|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|bearer)["']?\s*[:=]\s*)(["'])([^"'\s]{6,})\2/gi;

/** `.env` lines: `DB_PASSWORD=…`, `export OPENAI_API_KEY=…`. Keeps the name. */
const ENV_LINE = /^(\s*(?:export\s+)?[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|API_?KEY|TOKEN|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*)([^\s"'#]{6,})/gm;

/** Values that are clearly examples, not real credentials. */
const PLACEHOLDER =
  /^(?:string|null|none|true|false|undefined|token|secret|password|required|optional)$|your|example|changeme|placeholder|xxxx|\*\*\*|\.\.\.|<|>|\$\{|\{\{|process\.env|os\.environ|getenv|env\(/i;

/** The text with credentials replaced, and how many were replaced. */
export function redactText(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const re of PATTERNS) {
    out = out.replace(re, () => {
      count++;
      return HIDDEN;
    });
  }
  out = out.replace(URL_PASSWORD, (all, head: string, pass: string, at: string) => {
    if (PLACEHOLDER.test(pass) || pass === HIDDEN) return all;
    count++;
    return `${head}${HIDDEN}${at}`;
  });
  out = out.replace(ASSIGNED, (all, head: string, quote: string, value: string) => {
    if (PLACEHOLDER.test(value) || value.includes(HIDDEN)) return all;
    count++;
    return `${head}${quote}${HIDDEN}${quote}`;
  });
  out = out.replace(ENV_LINE, (all, head: string, value: string) => {
    if (PLACEHOLDER.test(value) || value.includes(HIDDEN)) return all;
    count++;
    return `${head}${HIDDEN}`;
  });
  return { text: out, count };
}

/** A copy of the conversation with credentials hidden in every message, and how many were hidden. */
export function redactConversation(conv: Conversation): { conversation: Conversation; count: number } {
  let count = 0;
  const clean = (s: string) => {
    const r = redactText(s);
    count += r.count;
    return r.text;
  };
  const block = (b: Block): Block => {
    switch (b.type) {
      case 'markdown':
      case 'text':
      case 'output':
      case 'notice':
        return { ...b, text: clean(b.text) };
      case 'reasoning':
        return { ...b, text: clean(b.text) };
      case 'code':
        return { ...b, code: clean(b.code) };
      case 'document':
        return { ...b, content: clean(b.content) };
      default:
        return b;
    }
  };
  const messages = conv.messages.map((m) => ({ ...m, blocks: m.blocks.map(block) }));
  return { conversation: { ...conv, messages }, count };
}
