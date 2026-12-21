import { STUDIO, STUDIO_SYNTAX } from '../../model/looks';

// The Typst layer of the PDF design. Generated documents import it; all user
// content reaches it as strings or as content built from strings, never as
// markup. Colours, fonts and reading-comfort settings come from /config.typ,
// written per export. Sizes are in em so the text-size setting scales
// everything (labels, headers, code) together.
export const TEMPLATE = String.raw`#import "/config.typ": cfg

#let rd = cfg.reading
#let dark = cfg.theme == "dark"
#let hc = rd.high-contrast
// The Studio look (Rune's OpenCode design); none for the classic look. See src/model/looks.ts.
#let studio = cfg.studio != none
#let ink = if dark { if hc { white } else { rgb("#e6e7eb") } } else { if hc { black } else { rgb("#1f2328") } }
#let pal = if studio {(
  // A reading tint, when chosen, stays the page colour.
  page: if not dark and rd.page-fill != rgb("#ffffff") { rd.page-fill } else { cfg.studio.page }, text: cfg.studio.ink,
  muted: cfg.studio.muted, faint: cfg.studio.faint, border: cfg.studio.border, subtle: cfg.studio.raised,
  user-bg: cfg.studio.raised, code-bg: cfg.studio.raised, code-head: cfg.studio.inset,
  accent: cfg.studio.accent, user-accent: cfg.studio.ink, link: cfg.studio.link, quote: cfg.studio.border,
  reason-bg: cfg.studio.raised, avatar-bg: cfg.studio.raised, user-avatar: cfg.studio.raised,
)} else if dark {(
  page: if hc { black } else { rgb("#17181c") }, text: ink,
  muted: if hc { rgb("#e0e0e0") } else { rgb("#a0a3ad") }, faint: if hc { rgb("#cfcfcf") } else { rgb("#71747e") },
  border: if hc { rgb("#9a9a9a") } else { rgb("#30333b") }, subtle: white.transparentize(94%),
  user-bg: rgb("#7ea8ff").transparentize(88%), code-bg: white.transparentize(95%), code-head: white.transparentize(92%),
  accent: if rd.minimal { ink } else { cfg.accent }, user-accent: if rd.minimal { ink } else { rgb("#7ea8ff") },
  link: if hc { rgb("#9cc3ff") } else { rgb("#7ea8ff") }, quote: rgb("#3d414b"), reason-bg: white.transparentize(97%),
  avatar-bg: white.transparentize(90%), user-avatar: rgb("#7ea8ff").transparentize(78%),
)} else {(
  page: rd.page-fill, text: ink,
  muted: if hc { rgb("#262626") } else { rgb("#57606a") }, faint: if hc { rgb("#3a3a3a") } else { rgb("#7d868f") },
  border: if hc { rgb("#4a4a4a") } else { rgb("#d0d7de") }, subtle: black.transparentize(96%),
  // Translucent fills blend with whatever page tint is chosen.
  user-bg: rgb("#2f6fdf").transparentize(if hc { 86% } else { 91% }), code-bg: black.transparentize(if hc { 92% } else { 96% }),
  code-head: black.transparentize(if hc { 88% } else { 93% }),
  accent: if rd.minimal { ink } else { cfg.accent }, user-accent: if rd.minimal { ink } else { rgb("#2f6fdf") },
  link: if hc { rgb("#0033cc") } else { rgb("#0a5fd0") }, quote: if hc { rgb("#4a4a4a") } else { rgb("#d0d7de") },
  reason-bg: black.transparentize(97.5%),
  avatar-bg: white, user-avatar: rgb("#2f6fdf").transparentize(86%),
)}

#let fallbacks = ("Twitter Color Emoji", ..cfg.extra-fonts, "Inter", "Libertinus Serif", "New Computer Modern Math")
#let mono = ("JetBrains Mono", "Twitter Color Emoji", ..cfg.extra-fonts, "Libertinus Serif")
// Titles, names and headings: Inter Tight, the display cut of Inter. Reading-comfort
// fonts are kept everywhere so their letter shapes stay consistent.
#let display = if studio and rd.family == "Inter" { ("Inter", ..fallbacks) } else if rd.family == "Inter" { ("Inter Tight", ..fallbacks) } else { (rd.family, ..fallbacks) }
/// Studio labels: small monospace capitals, as OpenCode shows names and metadata.
#let studio-label(s, fill: auto) = text(font: mono, size: 0.72em, weight: 500, tracking: 0.06em, fill: if fill == auto { pal.muted } else { fill }, upper(s))
#let display-tracking(t) = if rd.family == "Inter" and rd.tracking == 0em { t } else { rd.tracking }

/// A logo sized to the text, sitting on the baseline like a glyph. Logos always sit next to the
/// name they illustrate, so they are decoration: an artifact for screen readers (PDF/UA).
#let logo(path, size: 1em) = pdf.artifact(box(height: size, baseline: 0.16 * size, image(path, height: size)))

// ---------- inline pieces ----------

#let icode(s) = box(fill: pal.code-bg, inset: (x: 0.3em), outset: (y: 0.25em), radius: 0.3em, raw(s))

#let md-image-link(url, alt) = link(url, text(fill: pal.link, "[Image: " + alt + "]"))

#let math-fallback(latex, display: false) = if display {
  block(width: 100%, above: 0.8em, below: 0.8em, fill: pal.code-bg, radius: 4pt, inset: 8pt,
    raw(latex, lang: "latex", block: true))
} else { icode(latex) }

#let missing-image(name) = block(width: 100%, inset: 10pt, radius: 6pt, stroke: (paint: pal.border, dash: "dashed"),
  text(0.85em, fill: pal.muted, "Image not available: " + name))

// ---------- blocks ----------

#let plain-text(s) = {
  for (i, line) in s.split("\n").enumerate() {
    if i > 0 { linebreak() }
    line
  }
  parbreak()
}

/// Lines already built by the emitter (used with word anchors).
#let plain-lines(..lines) = {
  for (i, line) in lines.pos().enumerate() {
    if i > 0 { linebreak() }
    line
  }
  parbreak()
}

#let codeblock(lang, code, title: none, name: none, icon: none) = {
  let lang-label = if name != none { name } else if lang != "" { lang }
  // Header: the language with its logo on the left, the block's title on the right.
  block(width: 100%, breakable: true, above: 0.95em, below: 0.95em, fill: pal.code-bg,
    stroke: 0.5pt + pal.border, radius: 6pt, {
      if lang-label != none or title != none {
        block(width: 100%, below: 0pt, fill: pal.code-head, inset: (x: 10pt, y: 5pt), radius: (top: 6pt),
          text(0.74em, weight: 600, fill: pal.muted, font: if studio { mono } else { (rd.family, ..fallbacks) }, grid(columns: (auto, 1fr, auto), align: horizon,
            if lang-label != none {
              if icon != none { logo(icon, size: 1.15em); h(0.5em) }
              lang-label
            },
            [],
            if title != none { title },
          )))
      }
      block(width: 100%, above: 0pt, inset: (x: 10pt, y: 8pt),
        raw(code, lang: if lang == "" { none } else { lang }, block: true))
    })
}

#let output-block(title, body) = codeblock("", body, title: title)

#let math-block(eq) = block(width: 100%, above: 0.85em, below: 0.85em, breakable: false, eq)

#let img-block(img, w, h, caption: none, fill: none, small: false) = layout(size => {
  // Drawn diagrams (they have a fill) may use most of a page, so their labels stay readable.
  let max-h = if fill == none { 430pt } else { 620pt }
  let width = if w == none { size.width } else {
    let limit = if h == none or h == 0 { size.width } else { calc.min(size.width, max-h * w / h) }
    calc.min(w * 0.75pt, limit)
  }
  block(width: 100%, above: 0.9em, below: 0.9em, breakable: false, {
    align(if small { left } else { center }, box(radius: 6pt, clip: true, stroke: 0.5pt + pal.border, fill: fill, inset: if fill == none { 0pt } else { 8pt },
      img(width: if fill == none { width } else { calc.max(10pt, width - 16pt) })))
    if caption != none and caption != "" {
      v(3pt)
      align(center, text(0.8em, fill: pal.muted, caption))
    }
  })
})

#let attachment(name, meta) = block(above: 0.6em, below: 0.6em,
  box(fill: pal.subtle, stroke: 0.5pt + pal.border, radius: 5pt, inset: (x: 0.8em, y: 0.5em),
    text(0.9em, {
      "📎 "
      text(weight: 600, name)
      if meta != "" { text(fill: pal.muted, "  " + meta) }
    })))

#let notice(s) = block(above: 0.6em, below: 0.6em,
  text(0.84em, style: if rd.bold-emph { "normal" } else { "italic" }, fill: pal.muted, s))

#let reasoning-block(title, body) = block(width: 100%, breakable: true, above: 0.8em, below: 1em,
  fill: pal.reason-bg, stroke: (left: 2pt + pal.quote), inset: (left: 10pt, right: 8pt, y: 8pt),
  radius: (right: 4pt), {
    text(0.8em, weight: 700, fill: pal.muted, if title != none { title } else { "Reasoning" })
    parbreak()
    set text(0.9em, fill: pal.muted)
    body
  })

#let document-block(title, body) = block(width: 100%, breakable: true, above: 1em, below: 1em,
  stroke: 0.6pt + pal.border, radius: 8pt, {
    block(width: 100%, below: 0pt, fill: pal.subtle, inset: (x: 12pt, y: 7pt), radius: (top: 8pt),
      text(0.9em, weight: 700, title))
    block(width: 100%, above: 0pt, inset: 12pt, body)
  })

#let sources-list(items) = block(width: 100%, above: 1em, below: 0.6em, {
  if studio { studio-label("Sources") } else { text(0.74em, weight: 700, fill: pal.muted, tracking: 0.06em, "SOURCES") }
  v(2pt)
  set text(0.85em)
  enum(tight: true, ..items.map(((title, url, host)) => {
    link(url, title)
    if host != "" { text(fill: pal.faint, "  " + host) }
  }))
})

#let md-lead(body) = context block(sticky: true, width: 100%, above: par.spacing, below: par.spacing, body)
#let md-heading(level, body) = heading(level: level, outlined: false, bookmarked: level <= 3, body)

#let md-quote(body) = block(width: 100%, breakable: true, above: 0.9em, below: 0.9em,
  stroke: (left: 2.5pt + pal.quote), inset: (left: 10pt, y: 3pt), {
    set text(fill: pal.muted)
    body
  })

#let md-rule() = block(above: 1.1em, below: 1.1em, line(length: 100%, stroke: 0.6pt + pal.border))

#let md-list(ordered: false, start: 1, tight: true, tasks: false, items) = if ordered {
  enum(start: start, tight: tight, ..items)
} else if tasks {
  list(tight: tight, marker: none, body-indent: 0pt, ..items)
} else {
  list(tight: tight, ..items)
}

#let task-item(checked, body) = {
  box(baseline: 0.1em, width: 0.8em, height: 0.8em, stroke: 0.7pt + pal.muted, radius: 1.5pt,
    if checked { place(center + horizon, text(0.7em, weight: 700, fill: pal.accent, "✓")) })
  h(0.5em)
  body
}

#let md-table(aligns, header, rows) = {
  set text(0.9em)
  block(width: 100%, breakable: true, above: 1em, below: 1em, table(
    columns: aligns.len(),
    align: (x, y) => aligns.at(x),
    stroke: 0.5pt + pal.border,
    fill: (x, y) => if y == 0 { pal.subtle },
    inset: (x: 0.6em, y: 0.5em),
    table.header(..header.map(c => text(weight: 700, c))),
    ..rows.flatten(),
  ))
}

#let md-footnote(label, body) = block(above: 0.5em, text(0.85em, fill: pal.muted, {
  super(label)
  " "
  body
}))

// ---------- turns ----------

#let role-header(role, label, time, model) = {
  let accent = if role == "user" { pal.user-accent } else { pal.accent }
  let meta = text(0.78em, fill: pal.faint, (model, time).filter(x => x != none).join("  ·  "))
  block(sticky: true, above: if rd.separate-turns { 2.4em } else { 1.9em }, below: 0.8em, {
    if rd.separate-turns {
      line(length: 100%, stroke: 0.6pt + pal.border)
      v(0.6em)
    }
    if studio {
      grid(
        columns: (auto, 1fr), column-gutter: 0.9em, align: horizon,
        studio-label(label, fill: if role == "user" { pal.muted } else { pal.text }),
        text(font: mono, 0.7em, fill: pal.faint, (model, time).filter(x => x != none).join("  ·  ")),
      )
    } else if rd.minimal {
      // Plain, predictable label: no avatar, no colour.
      text(0.95em, weight: 700, label + ":")
      h(0.6em)
      meta
    } else {
      let avatar = pdf.artifact(if role == "user" {
        box(width: 1.8em, height: 1.8em, radius: 50%, fill: pal.user-avatar,
          align(center + horizon, image(cfg.user-icon, width: 0.95em)))
      } else {
        box(width: 1.8em, height: 1.8em, radius: 0.5em, fill: pal.avatar-bg, stroke: 0.5pt + pal.border,
          align(center + horizon, image(cfg.site-icon, width: 1.12em)))
      })
      grid(
        columns: (auto, auto, 1fr), column-gutter: 0.7em, align: horizon,
        avatar,
        text(font: display, 1.02em, weight: 600, tracking: display-tracking(0em), fill: accent, label),
        meta,
      )
    }
  })
}

#let turn(role: "assistant", label: "", bookmark: "", time: none, model: none, body) = {
  // Only questions go in the contents page; every message is a PDF bookmark.
  heading(level: 1, outlined: role == "user", bookmarked: true,
    supplement: role-header(role, label, time, model), bookmark)
  if role == "user" {
    block(width: 100%, breakable: true, fill: pal.user-bg, radius: if studio { 6pt } else { 8pt },
      stroke: if studio { 0.5pt + pal.border } else { none }, inset: (x: 1.1em, y: 0.95em), body)
  } else {
    block(width: 100%, breakable: true, body)
  }
}

// ---------- document ----------

#let doc(body) = {
  set document(title: cfg.title, author: "Chat2PDF", keywords: (cfg.source-label, "conversation"))
  set text(font: (rd.family, ..fallbacks), size: rd.size, fill: pal.text, lang: cfg.lang,
    tracking: rd.tracking, spacing: rd.spacing)
  set page(
    paper: cfg.paper,
    fill: pal.page,
    margin: (x: rd.margin-x, top: 2.3cm, bottom: 2.2cm),
    header: context if here().page() > 1 {
      set text(0.74em, fill: pal.faint)
      set text(font: mono, 0.92em) if studio
      grid(columns: (1fr, auto), align: horizon, cfg.title-short,
        if rd.minimal { cfg.source-label } else { logo(cfg.site-icon, size: 1.05em); h(0.4em); cfg.source-label })
      v(-3pt)
      line(length: 100%, stroke: 0.4pt + pal.border)
    },
    footer: context {
      set text(0.74em, fill: pal.faint)
      set text(font: mono, 0.92em) if studio
      align(center, counter(page).display("1 / 1", both: true))
    },
  )
  set par(leading: rd.leading, spacing: rd.par-spacing, justify: false)
  set list(indent: 2pt, body-indent: 0.6em)
  set enum(indent: 2pt, body-indent: 0.6em)
  show raw: set text(font: mono, size: 0.9em, tracking: 0pt, spacing: 100%)
  show raw.where(block: true): set text(size: 0.93em)
  show raw.where(block: true): set par(leading: 0.6em)
  set raw(theme: "/themes/dark.tmTheme") if dark and not rd.minimal
  // Minimal design: code without syntax colours.
  set raw(theme: "/themes/mono.tmTheme") if rd.minimal
  // Studio: Rune's syntax colours.
  set raw(theme: "/themes/studio.tmTheme") if studio
  show math.equation: set text(font: ("New Computer Modern Math", "Twitter Color Emoji", ..cfg.extra-fonts), tracking: 0pt)
  show link: set text(fill: pal.link)
  show link: it => if hc { underline(it) } else { it }
  // Bold instead of italics, which is harder to read for many dyslexic readers.
  show emph: it => if rd.bold-emph { strong(it.body) } else { it }
  show heading: it => {
    if it.level == 1 { it.supplement } else {
      // Levels are renumbered to nest under the message (see nestHeadings), so an answer's top heading is level 2.
      let size = (1.27em, 1.12em, 1.03em, 1em, 1em).at(calc.min(it.level - 2, 4))
      // A wrapped heading keeps its lines together, and stays clearly apart from the text below.
      block(sticky: true, above: calc.max(1.3, rd.par-spacing.em + 0.35) * 1em, below: calc.max(0.65, rd.par-spacing.em * 0.8) * 1em, {
        set par(leading: 0.55em)
        text(font: display, size: size, weight: 700, tracking: display-tracking(0em), it.body)
      })
    }
  }

  block(width: 100%, below: 1.4em, {
    if not rd.minimal {
      logo(cfg.site-icon, size: 1.25em)
      h(0.5em)
      if studio { studio-label(cfg.source-label) } else { text(0.78em, weight: 600, fill: pal.accent, tracking: 0.1em, upper(cfg.source-label)) }
      v(0.7em)
    }
    {
      set par(leading: 0.32em)
      // The title element is tagged as the document title in the PDF structure.
      show title: it => text(font: display, size: 2.2em, weight: 700, tracking: display-tracking(-0.008em), it.body)
      title(cfg.title)
    }
    v(0.65em)
    text(size: 0.88em, fill: pal.muted, cfg.meta)
    if cfg.url != none {
      linebreak()
      link(cfg.url, text(size: 0.83em, cfg.url))
    }
  })
  // With message separators on, the first separator already closes the cover.
  if cfg.contents {
    block(width: 100%, below: 1.6em, {
      // The title is drawn here: level-1 headings are message headers in this template.
      text(size: 1.15em, weight: 700, "Questions")
      v(0.3em)
      show outline.entry: set text(size: 0.92em)
      outline(title: none, target: heading.where(level: 1), depth: 1, indent: 0pt)
    })
  }
  if not rd.separate-turns { line(length: 100%, stroke: 0.6pt + pal.border) }
  body
}
`;

// One Dark–style syntax colours for the dark theme (Typst defaults to a light theme).
export const DARK_TM_THEME = tmTheme('Chat2PDF Dark', '#1d1f25', '#d7dae0', [
  ['comment', '#7f848e', 'italic'],
  ['string, string.quoted', '#98c379'],
  ['constant.numeric, constant.language, constant.character, constant.other', '#d19a66'],
  ['keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier', '#c678dd'],
  ['keyword.operator', '#56b6c2'],
  ['entity.name.function, support.function, meta.function-call', '#61afef'],
  ['entity.name.class, entity.name.type, support.class, support.type', '#e5c07b'],
  ['variable.parameter', '#e06c75'],
  ['variable.language, variable.other.readwrite.instance', '#e06c75'],
  ['entity.name.tag, meta.tag', '#e06c75'],
  ['entity.other.attribute-name', '#d19a66'],
  ['markup.heading', '#e06c75'],
  ['punctuation.definition.string', '#98c379'],
]);

/** Rune's syntax colours for the Studio look. */
export function studioTmTheme(dark: boolean): string {
  const p = dark ? STUDIO.dark : STUDIO.light;
  return tmTheme('Chat2PDF Studio', p.raised, p.ink, STUDIO_SYNTAX[dark ? 'dark' : 'light']);
}

/** No colours, only weight for keywords and muted comments: for the minimal design. */
export function monoTmTheme(dark: boolean): string {
  const fg = dark ? '#e6e7eb' : '#1f2328';
  const dim = dark ? '#a0a3ad' : '#57606a';
  return tmTheme('Chat2PDF Mono', dark ? '#1d1f25' : '#ffffff', fg, [
    ['comment', dim],
    ['keyword, storage', fg, 'bold'],
  ]);
}

function tmTheme(name: string, bg: string, fg: string, rules: string[][]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>name</key><string>${name}</string>
<key>settings</key><array>
<dict><key>settings</key><dict><key>background</key><string>${bg}</string><key>foreground</key><string>${fg}</string></dict></dict>
${rules
  .map(
    ([scope, color, style]) =>
      `<dict><key>scope</key><string>${scope}</string><key>settings</key><dict><key>foreground</key><string>${color}</string>${
        style ? `<key>fontStyle</key><string>${style}</string>` : ''
      }</dict></dict>`,
  )
  .join('\n')}
</array></dict></plist>`;
}
