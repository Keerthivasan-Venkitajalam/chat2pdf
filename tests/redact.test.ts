import { describe, expect, it } from 'vitest';
import { HIDDEN, redactConversation, redactText } from '../src/model/redact';
import type { Conversation } from '../src/model/types';

const hidden = (s: string) => redactText(s).text;

describe('hiding secrets', () => {
  it('hides provider keys by their fixed shapes', () => {
    const keys = [
      `sk-proj-${'Ab3'.repeat(16)}`,
      `sk-ant-api03-${'x9Y'.repeat(20)}`,
      `ghp_${'a1B2'.repeat(9)}`,
      'AKIAIOSFODNN7EXAMPLE',
      `AIza${'SyD3'.repeat(8)}abc`,
      `xoxb-123456789012-${'abc'.repeat(6)}`,
      `hf_${'Q7w'.repeat(11)}`,
      `sk_live_${'4eC39HqLyjWDarjtT1zdp7dc'}`,
      `glpat-${'xY12'.repeat(6)}`,
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    ];
    for (const k of keys) expect(hidden(`key: ${k} end`)).toBe(`key: ${HIDDEN} end`);
  });

  it('hides private key blocks whole', () => {
    const pem = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\nAAAA\n-----END OPENSSH PRIVATE KEY-----';
    expect(hidden(`Here:\n${pem}\nDone`)).toBe(`Here:\n${HIDDEN}\nDone`);
  });

  it('keeps the name and quotes of assigned passwords, and the rest of a connection URL', () => {
    expect(hidden(`password = "hunter2!x"`)).toBe(`password = "${HIDDEN}"`);
    expect(hidden(`{"api_key": "9f8e7d6c5b4a"}`)).toBe(`{"api_key": "${HIDDEN}"}`);
    expect(hidden('postgres://admin:S3cretPass@db.internal:5432/app')).toBe(`postgres://admin:${HIDDEN}@db.internal:5432/app`);
    expect(hidden('DB_PASSWORD=correcthorse\nexport OPENAI_API_KEY=abc123def456')).toBe(`DB_PASSWORD=${HIDDEN}\nexport OPENAI_API_KEY=${HIDDEN}`);
  });

  it('leaves examples, placeholders and ordinary text alone', () => {
    const keep = [
      'Install sk-learn-compatible-estimators with pip.',
      'api_key = "YOUR_API_KEY"',
      'password = os.environ["DB_PASSWORD"]',
      'api_key = process.env.OPENAI_API_KEY',
      '"api_key": "string"',
      'OPENAI_API_KEY=your-key-here',
      'https://example.com/path?q=1',
      'git clone https://github.com/user/repo.git',
      'The risk-assessment-framework-document-v2 is ready.',
    ];
    for (const s of keep) expect(hidden(s)).toBe(s);
  });

  it('counts and hides in every kind of block', () => {
    const key = `sk-${'Zz9'.repeat(12)}`;
    const conv: Conversation = {
      id: 'c',
      title: 'Keys',
      source: 'chatgpt',
      assets: {},
      messages: [
        { id: 'u', role: 'user', blocks: [{ type: 'text', text: `my key is ${key}` }] },
        {
          id: 'a',
          role: 'assistant',
          blocks: [
            { type: 'markdown', text: `Use ${key}` },
            { type: 'code', language: 'py', code: `client = OpenAI(api_key="${key}")` },
            { type: 'document', title: 'env', content: `KEY=${key}` },
          ],
        },
      ],
    };
    const { conversation, count } = redactConversation(conv);
    expect(count).toBe(4);
    expect(JSON.stringify(conversation)).not.toContain(key);
    expect(JSON.stringify(conv)).toContain(key);
  });
});
