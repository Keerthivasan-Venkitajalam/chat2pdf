// One small example of every Mermaid diagram type (Mermaid 12), for the diagram audit.

export const MERMAID_GALLERY: Record<string, string> = {
  flowchart: 'flowchart LR\n  A[Start] --> B{Is it ok?}\n  B -- Yes --> C[Ship it]\n  B -- No --> D[Fix]\n  D --> B',
  graph: 'graph TD\n  Client -->|HTTPS| API\n  API --> DB[(Postgres)]\n  API --> Cache[(Valkey)]',
  sequence: 'sequenceDiagram\n  participant U as User\n  participant S as Server\n  U->>S: Upload PDF\n  S-->>U: Scan result\n  Note over U,S: TLS encrypted',
  class: 'classDiagram\n  class Animal {\n    +String name\n    +speak() void\n  }\n  Animal <|-- Dog',
  state: 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Running: start\n  Running --> Idle: stop\n  Running --> [*]',
  er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE_ITEM : contains',
  journey: 'journey\n  title Checkout\n  section Cart\n    Add item: 5: User\n    Pay: 3: User',
  gantt: 'gantt\n  title Release\n  dateFormat YYYY-MM-DD\n  section Build\n  Code :a1, 2026-01-01, 5d\n  Test :after a1, 3d',
  pie: 'pie title Hosting\n  "DigitalOcean" : 45\n  "AWS" : 40\n  "Other" : 15',
  quadrant:
    'quadrantChart\n  title Effort vs impact\n  x-axis Low effort --> High effort\n  y-axis Low impact --> High impact\n  quadrant-1 Plan\n  quadrant-2 Do now\n  quadrant-3 Skip\n  quadrant-4 Delegate\n  Valkey: [0.3, 0.8]\n  ClamAV: [0.6, 0.7]',
  requirement:
    'requirementDiagram\n  requirement scan {\n    id: 1\n    text: Scan uploads\n    risk: high\n    verifymethod: test\n  }\n  element clamav {\n    type: service\n  }\n  clamav - satisfies -> scan',
  gitgraph: 'gitGraph\n  commit\n  branch feature\n  commit\n  checkout main\n  merge feature',
  c4: 'C4Context\n  title System\n  Person(user, "User")\n  System(app, "BauWin")\n  Rel(user, app, "Uses")',
  mindmap: 'mindmap\n  root((Security))\n    Network\n      VPN\n      Firewall\n    Files\n      ClamAV',
  timeline: 'timeline\n  title Roadmap\n  2026 : Audit : Valkey\n  2027 : VPN',
  zenuml: '',
  sankey: 'sankey-beta\nTraffic,API,60\nTraffic,Static,40\nAPI,DB,35\nAPI,Cache,25',
  xychart: 'xychart-beta\n  title "Requests"\n  x-axis [Mon, Tue, Wed]\n  y-axis "Count" 0 --> 100\n  bar [30, 60, 90]\n  line [20, 50, 80]',
  block: 'block-beta\n  columns 3\n  a["Frontend"] b["API"] c["DB"]\n  a --> b\n  b --> c',
  packet: 'packet-beta\n  0-15: "Source Port"\n  16-31: "Destination Port"\n  32-63: "Sequence Number"',
  kanban: 'kanban\n  Todo\n    t1[Write tests]\n  Done\n    t2[Ship]',
  architecture:
    'architecture-beta\n  group cloud(cloud)[Cloud]\n  service api(server)[API] in cloud\n  service db(database)[DB] in cloud\n  api:R --> L:db',
  radar: 'radar-beta\n  axis A["Speed"], B["Cost"], C["Safety"]\n  curve x["AWS"]{4, 2, 5}\n  curve y["DO"]{3, 4, 3}',
  treemap: 'treemap-beta\n"Costs"\n    "Compute": 60\n    "Storage": 25\n    "Network": 15',
};
