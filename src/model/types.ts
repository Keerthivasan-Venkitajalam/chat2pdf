// The site-neutral conversation model. Site adapters (ChatGPT, Claude, Gemini,
// Perplexity, Grok, DeepSeek) produce it; exporters (PDF, Word, Markdown) only ever read it.

import type { Look } from './looks';
import { DEFAULT_READING, type ReadingOptions } from './reading';

export type Role = 'user' | 'assistant';

export type Source = 'chatgpt' | 'claude' | 'gemini' | 'perplexity' | 'grok' | 'deepseek' | 'notebook';

/** Display names and accent colours per assistant. */
export const SOURCES: Record<Source, { name: string; assistant: string; accent: string; accentDark: string }> = {
  chatgpt: { name: 'ChatGPT', assistant: 'ChatGPT', accent: '#0e9f6e', accentDark: '#19c37d' },
  claude: { name: 'Claude', assistant: 'Claude', accent: '#c15f3c', accentDark: '#e08a68' },
  gemini: { name: 'Gemini', assistant: 'Gemini', accent: '#1a73e8', accentDark: '#8ab4f8' },
  perplexity: { name: 'Perplexity', assistant: 'Perplexity', accent: '#20808d', accentDark: '#3fb6c4' },
  grok: { name: 'Grok', assistant: 'Grok', accent: '#3b3f46', accentDark: '#c9ccd3' },
  deepseek: { name: 'DeepSeek', assistant: 'DeepSeek', accent: '#4d6bfe', accentDark: '#8fa2ff' },
  // Gemini Notebook, formerly NotebookLM.
  notebook: { name: 'Gemini Notebook', assistant: 'Gemini Notebook', accent: '#3c4043', accentDark: '#c4c7c5' },
};

export interface Conversation {
  id: string;
  title: string;
  source: Source;
  url?: string;
  model?: string;
  createdAt?: string; // ISO 8601
  updatedAt?: string;
  messages: Message[];
  assets: Record<string, Asset>;
  /** Mermaid diagrams drawn by the export engine: trimmed diagram source → SVG asset id. */
  diagrams?: Record<string, string>;
  /**
   * Set when the whole conversation could not be confirmed (a site read from the page, or an API
   * that caps its answer). Absent: read through the site's own data, so nothing is missing.
   */
  incomplete?: string;
  /** After choosing messages: how many the conversation has in all. */
  totalMessages?: number;
}

export interface Message {
  id: string;
  role: Role;
  model?: string;
  createdAt?: string;
  blocks: Block[];
}

export type Block =
  /** Assistant prose: rendered as GitHub-flavoured Markdown with math. */
  | { type: 'markdown'; text: string }
  /** User-typed text: shown verbatim, whitespace preserved. */
  | { type: 'text'; text: string }
  | { type: 'code'; language: string; code: string; title?: string; tool?: boolean }
  | { type: 'output'; text: string; title?: string; tool?: boolean }
  /** `width`: the size the chat showed it at, in CSS pixels (a 76 px logo stays a logo). */
  | { type: 'image'; assetId: string; alt?: string; caption?: string; width?: number }
  | { type: 'attachment'; name: string; mimeType?: string; size?: number }
  | { type: 'reasoning'; title?: string; text: string }
  /** Long-form documents: ChatGPT canvas, Claude artifacts. */
  | { type: 'document'; title: string; language?: string; content: string }
  | { type: 'sources'; items: SourceLink[] }
  | { type: 'notice'; text: string; tool?: boolean };

export interface SourceLink {
  title: string;
  url: string;
}

export interface Asset {
  id: string;
  name: string;
  mimeType: string;
  /** Adapter-specific reference used to download the bytes. */
  pointer?: string;
  data?: Uint8Array;
  width?: number;
  height?: number;
  error?: string;
}

/** A chat as a site's history lists it, for choosing several to export. */
export interface ChatSummary {
  id: string;
  title: string;
  url: string;
  /** ISO time of the last change, when the site says. */
  updated?: string;
}

export type Format = 'pdf' | 'docx' | 'html' | 'markdown' | 'json' | 'txt';

/** `phone` is a page as wide as a phone's screen, so a PDF reads there without zooming. */
export type Paper = 'a4' | 'us-letter' | 'phone';

export interface ExportOptions {
  format: Format;
  theme: 'light' | 'dark';
  paper: Paper;
  /** The design of the page (see looks.ts). */
  look: Look;
  /** Language of the document's own words ("You", "Sources", dates); English when absent. */
  locale?: string;
  /** Font, spacing, colour and layout for comfortable reading (see reading.ts). */
  reading: ReadingOptions;
  includeReasoning: boolean;
  includeToolCalls: boolean;
  includeTimestamps: boolean;
  /** A contents page listing each question (PDF). */
  contents: boolean;
  /** Draw Mermaid diagrams as pictures instead of showing their source. */
  renderDiagrams: boolean;
  /** Export only these messages (ids); all messages when absent. */
  messageIds?: string[];
  /** Include the user's own messages; off gives the answers only. */
  includeQuestions: boolean;
  /** Replace API keys, tokens, private keys and passwords with a marker (see redact.ts). */
  hideSecrets: boolean;
  /** Start each question on a new page (PDF, Word). */
  pageBreaks: boolean;
  /** Set by "Copy": a lean web page for the clipboard, handed back instead of saved. */
  clipboard?: boolean;
  /** Fetch Noto fonts for scripts the bundled fonts don't cover (fonts only; no chat data is sent). */
  extraFonts: boolean;
}

export const DEFAULT_OPTIONS: ExportOptions = {
  format: 'pdf',
  theme: 'light',
  paper: 'a4',
  look: 'classic',
  reading: DEFAULT_READING,
  includeReasoning: false,
  includeToolCalls: true,
  includeTimestamps: false,
  contents: false,
  renderDiagrams: true,
  includeQuestions: true,
  hideSecrets: true,
  pageBreaks: false,
  extraFonts: true,
};
