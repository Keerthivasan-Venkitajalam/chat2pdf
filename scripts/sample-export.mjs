// Builds small data exports with the layout ChatGPT and Claude use, from the test fixtures.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { makePng } from './png.mjs';

const FIXTURES = join(resolve(import.meta.dirname, '..'), 'tests', 'fixtures');
const read = (name) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const json = (value) => strToU8(JSON.stringify(value));

/** A small believable history: [title, question, answer, days before 12 December 2026]. */
export const SAMPLE_CHATS = [
  [
    'Sourdough that does not spread',
    'My loaf comes out flat. Why?',
    'Most often the dough holds too much water for the flour. Try 5% less water and a longer cold proof.',
    3,
  ],
  ['Watering plan for the balcony', 'How often should I water tomatoes in pots?', 'Deeply, once a day in summer. Let the water run out of the pot.', 41],
  ['Fixing a leaky tap', 'The kitchen tap drips after closing.', 'Turn off the water under the sink first, then replace the washer.', 88],
  [
    'Marathon plan, 16 weeks',
    'I run 25 km a week. Can I finish a marathon in spring?',
    'Yes. Build slowly, and practise drinking water and eating on long runs.',
    120,
  ],
  [
    'Kyoto in four days',
    'Plan four days in Kyoto with one slow morning.',
    'Start at Nanzen-ji and follow the canal. The water is at its clearest before nine.',
    205,
  ],
  ['Physics: why is the sea blue?', 'Explain it to a ten-year-old.', 'Water swallows red light first, so what comes back to your eyes is mostly blue.', 260],
  ['Camping list for two nights', 'We have a small car and one tent.', 'Pack light: 4 litres of water each per day is the heaviest thing you will carry.', 341],
  ['Watercolour basics', 'What paper should a beginner buy?', 'Cotton paper, 300 gsm. Cheaper paper buckles as soon as water touches it.', 420],
  ['Rent letter to the landlord', 'The boiler broke twice this winter.', 'Keep it factual: the dates without hot water, and what you are asking for.', 498],
  ['Aquarium for a first timer', 'Is 60 litres enough for small fish?', 'It is. Let the water cycle for four weeks before the fish move in.', 610],
];

/**
 * Numbered conversations files, uploads named after their id, and the files that come along.
 * `told` replaces the plain older chats: [title, question, answer, days ago].
 */
export function chatgptExport(older = 250, told = undefined) {
  const chat = read('chatgpt-conversation.json');
  const text = (id, parent, children, role, when, words) => ({
    id,
    parent,
    children,
    message: { id, author: { role }, create_time: when, content: { content_type: 'text', parts: [words] }, metadata: {} },
  });
  const simple = (i) => {
    const [title, question, answer, days] = told?.[i] ?? [];
    const when = told ? Date.UTC(2026, 11, 12) / 1000 - days * 86_400 : 1_700_000_000 - i * 86_400;
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    return {
      title: title ?? (i === 0 ? 'New chat' : `Older chat ${i}`),
      conversation_id: id,
      create_time: when,
      update_time: when,
      current_node: 'b',
      mapping: {
        root: { id: 'root', parent: null, children: ['a'] },
        a: text('a', 'root', ['b'], 'user', when, question ?? (i === 0 ? 'Which plants need the least light?' : `Question ${i}`)),
        b: text('b', 'a', [], 'assistant', when + 5, answer ?? (i === 7 ? 'It is called *photosynthesis*.' : `Answer ${i}`)),
      },
    };
  };
  const chats = [chat, ...Array.from({ length: told?.length ?? older }, (_, i) => simple(i))];
  return zipSync({
    'conversations-000.json': json(chats.slice(0, 100)),
    'conversations-001.json': json(chats.slice(100)),
    'file-CHART1-chart.png': makePng(640, 400),
    'dalle-generations/file-PLOT1-2f6a.png': makePng(400, 240),
    'chat.html': strToU8('<p>'.repeat(100_000)),
    'user.json': json({ id: 'user-1' }),
  });
}

/** A flat list of messages without links between them, and only the names of uploads. */
export function claudeExport() {
  const chat = read('claude-conversation.json');
  const byId = new Map(chat.chat_messages.map((m) => [m.uuid, m]));
  const branch = [];
  for (let m = byId.get(chat.current_leaf_message_uuid); m; m = byId.get(m.parent_message_uuid)) branch.unshift(m);
  const messages = branch.map(({ parent_message_uuid, index, files_v2, ...m }) => ({ ...m, files: (files_v2 ?? []).map((f) => ({ file_name: f.file_name })) }));
  const { uuid, name, created_at, updated_at } = chat;
  return zipSync({
    'conversations.json': json([{ uuid, name, created_at, updated_at, account: { uuid: 'a' }, chat_messages: messages }]),
    'users.json': json([]),
  });
}
