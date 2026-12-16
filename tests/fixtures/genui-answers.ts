// ChatGPT answers written in its layout markup, as captured from real chats (December 2026).

export const WHATSAPP = `You need to change this through **Meta Business Manager / WhatsApp Manager**, not through MSG91.

## 1. Website to use

<row align="center" gap={2}>
  <favicon url="https://business.facebook.com" size="24px"/>
  **Meta Business Manager**
  <spacer/>
  <badge color="success">Correct platform</badge>
</row>

<Link url="https://business.facebook.com/latest/whatsapp_manager" title="Open Meta WhatsApp Manager"/>

## 2. Steps to change the display name

1. Change the display name from \`Navicon Infraprojects\` to \`BauWin\`.
2. Submit it for Meta review.

<Cite refs={["turn319540search0","turn319540search3","turn319540search9"]}/>

Each phone number can have its own display name. <Cite refs={["turn319540search11","turn319540search1"]}/>

## 4. Regarding your current MSG91 screen

<AsyncImage query="Meta WhatsApp Manager phone numbers display name edit pencil interface" aspectRatio="16:9" width="100%" />

The warning in your screenshot says:`;

export const CLOUD = `### 1. Current architecture

Based on your explanation:

<box border radius="lg" gap={3} padding={3}>
  **Bautech**
  <box background="rgba(59,130,246,0.08)" radius="md" padding={3} gap={1}>
    <row align="center" justify="between">
      **Backend**
      <badge color="info">DigitalOcean</badge>
    </row>
    Bangalore region
  </box>
  <box background="rgba(16,185,129,0.08)" radius="md" padding={3}>
    <row align="center" justify="between">
      **Database**
      <badge color="success">AWS</badge>
    </row>
    Supabase – Mumbai region
  </box>
  <divider color="subtle"/>
  **Proposed shared infrastructure**
  <box background="rgba(168,85,247,0.09)" radius="md" padding={3} gap={2}>
    <row align="center" justify="between">
      **Valkey**
      <badge color="discovery">Evaluation</badge>
    </row>
    Shared caching and Redis-compatible operations.
    <divider color="subtle"/>
    <row align="center" justify="between">
      **ClamAV**
      <badge color="discovery">Evaluation</badge>
    </row>
    File-upload scanning for PDFs, images and other attachments.
  </box>
</box>

The proposed idea is to run Valkey and ClamAV centrally.

#### Option A: Public endpoint with restricted access

<box border radius="lg" padding={3} gap={2}>
  <box background="rgba(59,130,246,0.09)" radius="md" padding={3} align="center">
    **Bautech Backend**
    <text color="secondary" size="xs">DigitalOcean – Bangalore</text>
  </box>
  <box align="center" gap={1}>
    <icon name="arrow-down-up" color="secondary" size="xl"/>
    <text color="secondary" size="xs">HTTPS / TLS encrypted communication</text>
  </box>
  <box background="rgba(245,158,11,0.09)" radius="md" padding={3} align="center">
    **AWS EC2**
    <text color="secondary" size="xs">Public endpoint + strict inbound firewall</text>
  </box>
  <grid columns={2} gap={2}>
    <grid-item>
      <box background="rgba(16,185,129,0.08)" radius="md" padding={2} align="center">
        **Valkey**
        <text color="secondary" size="xs">Port 6379</text>
      </box>
    </grid-item>
    <grid-item>
      <box background="rgba(16,185,129,0.08)" radius="md" padding={2} align="center">
        **ClamAV API**
        <text color="secondary" size="xs">Private application API</text>
      </box>
    </grid-item>
  </grid>
</box>

**Important:** Do not expose ClamAV's raw TCP port. <Cite refs={["turn961530search0","turn961530search10"]}/>

\`\`\`html
<box border>kept as code</box>
\`\`\`

Inline code stays too: \`<badge>x</badge>\`.`;

/** The shape of a live answer (December 2026): results keyed by id, no positions recorded. */
export const LOGO_CARD = `### Valkey

<row align="center" gap={3}>
  <AsyncImage query="Valkey open source key value database logo" aspectRatio="1:1" maxWidth="76px" radius="lg"/>
  <box flex="1" gap={1}>
    **<Entity value="Valkey" category="software" disambig="Open-source in-memory key-value database"/>**
    <text color="secondary" size="xs">Open-source Redis-compatible database</text>
    <text size="sm">Caching, queues, sessions and other in-memory workloads.</text>
  </box>
</row>

Valkey keeps compatibility with Redis OSS 7.2. <Cite refs={["turn961530search15","turn961530search4"]}/>

See <Link ref="turn375274search1" title="AWS Site-to-Site VPN"/>.

<CodeBlock language="mermaid" editable>
flowchart TD
    A[User uploads file] --> B[Store in quarantine]
    B --> C{Scan result}
</CodeBlock>`;

export const LOGO_CARD_META = {
  content_references: [
    { type: 'client_defined_widget', category: 'code_block', matched_text: '```mermaid\n\nflowchart TD\n    A[User uploads file]', start_idx: 0, end_idx: 10, refs: [], data: { content: 'flowchart TD' } },
    { type: 'hidden', matched_text: '', start_idx: 0, end_idx: 0 },
  ],
  search_result_groups: [
    {
      domain: 'docs.aws.amazon.com',
      entries: [{ url: 'https://docs.aws.amazon.com/vpn/latest/s2svpn/', title: 'AWS Site-to-Site VPN', ref_id: { turn_index: 375274, ref_type: 'search', ref_index: 1 } }],
    },
  ],
  model_dil_v2: {
    fallbackMarkdown: '# fallback',
    appData: {
      opGenui: {
        componentResults: {
          'a588d0a9-b3f2-5d84-b96a-e7dbc7573701': {
            status: 'resolved',
            state: {
              frame_max_width: '76px',
              images: [
                {
                  url: 'https://valkey.io/',
                  content_url: 'https://images.openai.com/static-rsc-4/valkey-logo',
                  image_search_query: 'Valkey open source key value database logo',
                  title: 'Valkey',
                },
              ],
            },
          },
          '0b1c': { status: 'resolved', state: { value: 'Valkey' } },
          '9f2e': {
            status: 'resolved',
            state: {
              items: [
                { url: 'https://valkey.io/topics/migration/?utm_source=chatgpt.com', ref_id: 'turn961530search15', title: 'Migration', source_label: 'Valkey' },
                { url: 'https://valkey.io/docs/?utm_source=chatgpt.com', ref_id: 'turn961530search4', title: 'Docs', source_label: 'Valkey' },
              ],
            },
          },
        },
      },
    },
  },
};
