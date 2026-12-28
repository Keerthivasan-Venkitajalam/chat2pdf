// The Typst layer of the PDF design. Generated documents import it; all user
// content reaches it as strings or as content built from strings, never as
// markup. Colours, fonts, the page and reading-comfort settings come from
// /config.typ, written per export. Sizes are in em so the text-size setting
// scales everything (labels, headers, code) together.
//
// Classic and Studio share one layout. Academic, Editorial and Terminal (cfg.palette) are pages of
// their own: each block below that differs between them says so where it is drawn.
export const TEMPLATE = String.raw`#import "/config.typ": cfg

#let rd = cfg.reading
#let page-of = cfg.page
#let dark = cfg.theme == "dark"
#let hc = rd.high-contrast
#let plain = rd.minimal
// The Studio look (Rune's OpenCode design); none for the others. See src/model/looks.ts.
#let studio = cfg.studio != none
#let academic = cfg.look == "academic"
#let editorial = cfg.look == "editorial"
#let terminal = cfg.look == "terminal"
#let themed = cfg.palette != none
#let phone = page-of.width < 300pt
#let ink = if dark { if hc { white } else { rgb("#e6e7eb") } } else { if hc { black } else { rgb("#1f2328") } }
// A reading tint, when chosen, stays the page colour, and the fills of a look let it through.
#let tinted = not dark and rd.page-fill != rgb("#ffffff")
#let on-tint(fill, share) = if tinted { black.transparentize(share) } else { fill }
#let pal = if themed or studio {
  let p = if themed { cfg.palette } else { (..cfg.studio, user: cfg.studio.ink) }
  let raised = on-tint(p.raised, 95.5%)
  (
    page: if tinted { rd.page-fill } else { p.page }, text: p.ink, muted: p.muted, faint: p.faint,
    border: on-tint(p.border, 82%), subtle: raised, user-bg: raised, code-bg: raised, code-head: on-tint(p.inset, 92%),
    accent: p.accent, user-accent: p.user, link: p.link, quote: on-tint(p.border, 78%),
    reason-bg: raised, avatar-bg: raised, user-avatar: raised,
  )
} else if dark {(
  page: if hc { black } else { rgb("#17181c") }, text: ink,
  muted: if hc { rgb("#e0e0e0") } else { rgb("#a0a3ad") }, faint: if hc { rgb("#cfcfcf") } else { rgb("#71747e") },
  border: if hc { rgb("#9a9a9a") } else { rgb("#30333b") }, subtle: white.transparentize(94%),
  user-bg: rgb("#7ea8ff").transparentize(88%), code-bg: white.transparentize(95%), code-head: white.transparentize(92%),
  accent: if plain { ink } else { cfg.accent }, user-accent: if plain { ink } else { rgb("#7ea8ff") },
  link: if hc { rgb("#9cc3ff") } else { rgb("#7ea8ff") }, quote: rgb("#3d414b"), reason-bg: white.transparentize(97%),
  avatar-bg: white.transparentize(90%), user-avatar: rgb("#7ea8ff").transparentize(78%),
)} else {(
  page: rd.page-fill, text: ink,
  muted: if hc { rgb("#262626") } else { rgb("#57606a") }, faint: if hc { rgb("#3a3a3a") } else { rgb("#7d868f") },
  border: if hc { rgb("#4a4a4a") } else { rgb("#d0d7de") }, subtle: black.transparentize(96%),
  // Translucent fills blend with whatever page tint is chosen.
  user-bg: rgb("#2f6fdf").transparentize(if hc { 86% } else { 91% }), code-bg: black.transparentize(if hc { 92% } else { 96% }),
  code-head: black.transparentize(if hc { 88% } else { 93% }),
  accent: if plain { ink } else { cfg.accent }, user-accent: if plain { ink } else { rgb("#2f6fdf") },
  link: if hc { rgb("#0033cc") } else { rgb("#0a5fd0") }, quote: if hc { rgb("#4a4a4a") } else { rgb("#d0d7de") },
  reason-bg: black.transparentize(97.5%),
  avatar-bg: white, user-avatar: rgb("#2f6fdf").transparentize(86%),
)}

// ---------- fonts ----------

#let serif = academic or editorial
#let fallbacks = ("Twitter Color Emoji", ..cfg.extra-fonts, ..if serif { ("Libertinus Serif", "Inter") } else { ("Inter", "Libertinus Serif") }, "New Computer Modern Math")
#let mono = ("JetBrains Mono", "Twitter Color Emoji", ..cfg.extra-fonts, "Libertinus Serif", "New Computer Modern Math")
#let body-font = (cfg.fonts.text, ..fallbacks)
// Titles, names and headings. Reading-comfort fonts are kept everywhere so their letter shapes stay consistent.
#let display = (cfg.fonts.display, ..fallbacks)
#let label-font = (cfg.fonts.label, ..fallbacks)
/// Studio labels: small monospace capitals, as OpenCode shows names and metadata.
#let studio-label(s, fill: auto) = text(font: mono, size: 0.72em, weight: 500, tracking: 0.06em, fill: if fill == auto { pal.muted } else { fill }, upper(s))
/// Tightened titles only in the fonts drawn for it.
#let display-tracking(t) = if cfg.fonts.own and rd.tracking == 0em { t } else { rd.tracking }
#let label-tracking(t) = calc.max(t, rd.tracking)

// ---------- helpers ----------

/// The side where lines start: left, or right in Arabic and Hebrew.
#let start = if cfg.rtl { right } else { left }
#let at-start(v) = if cfg.rtl { (right: v) } else { (left: v) }
#let at-ends(s, e) = if cfg.rtl { (right: s, left: e) } else { (left: s, right: e) }

/// A logo sized to the text, sitting on the baseline like a glyph. Logos always sit next to the
/// name they illustrate, so they are decoration: an artifact for screen readers (PDF/UA).
#let logo(path, size: 1em) = pdf.artifact(box(height: size, baseline: 0.16 * size, image(path, height: size)))

/// A date or model name in the direction of its own words, whatever the direction of the chat.
#let fact(s) = if cfg.rtl and not cfg.rtl-labels { box(text(dir: ltr, s)) } else { s }

/// Facts on one line, with a dot between them.
#let dotted(items) = items.filter(x => x != none and x != "").map(fact).join("  ·  ")

/// The narrowest width that keeps the same number of lines, so a wrapped title has even lines.
#let balanced(body, align-to: start) = layout(size => {
  let height-at(w) = measure(block(width: w, body)).height
  let full = height-at(size.width)
  let (low, high) = (0pt, size.width)
  if measure(body).width > size.width {
    for _ in range(9) {
      let mid = (low + high) / 2
      if height-at(mid) > full { low = mid } else { high = mid }
    }
  }
  align(align-to, block(width: high, body))
})

// Places inside a long word, path or key where a line may end. They add nothing to copied text.
#let gap = h(0.001pt)
#let pieces(..parts) = parts.pos().join(gap)
#let split-long(s) = s.matches(regex("[^/\\\\._?&=:,;|+-]{1,10}[/\\\\._?&=:,;|+-]*|[/\\\\._?&=:,;|+-]+")).map(m => m.text).join(gap)

// ---------- inline pieces ----------

#let icode(s) = box(fill: pal.code-bg, inset: (x: 0.3em), outset: (y: 0.25em), radius: if terminal { 0pt } else { 0.3em }, raw(s))
/// Code too long to keep on one line: the shade follows it from line to line.
#let icode-long(..parts) = highlight(fill: pal.code-bg, extent: 0pt, top-edge: "ascender", bottom-edge: "descender",
  parts.pos().map(raw).join(gap))

#let md-image-link(url, label) = link(url, text(fill: pal.link, label))

#let math-fallback(latex, display: false) = if display {
  block(width: 100%, above: 0.8em, below: 0.8em, fill: pal.code-bg, radius: if themed { 0pt } else { 4pt }, inset: 8pt,
    raw(latex, lang: "latex", block: true))
} else { icode(latex) }

#let missing-image(message) = block(width: 100%, inset: 10pt, radius: if themed { 0pt } else { 6pt }, stroke: (paint: pal.border, dash: "dashed"),
  text(0.85em, fill: pal.muted, message))

// ---------- blocks ----------

/// Lines already built by the emitter (strings, or content with word anchors and long words).
#let plain-lines(..lines) = {
  for (i, line) in lines.pos().enumerate() {
    if i > 0 { linebreak() }
    line
  }
  parbreak()
}
#let plain-text(s) = plain-lines(..s.split("\n"))

/// Lines of their natural length, for a paragraph with a path or address that would tear holes in it.
#let ragged(body) = {
  set par(justify: false)
  set text(hyphenate: false)
  body
}

/// Something wide (a table of many columns, long lines of code) may use the column of names too.
#let names-column = if page-of.aside > 0pt { page-of.aside + page-of.gutter } else { 0pt }
#let wide(on, body) = if on and names-column > 0pt {
  block(width: 100%, breakable: true, above: 1.2em, below: 1.2em, pad(..at-start(-names-column), body))
} else { body }

/// The code itself. With "wraps", some line is longer than the page: what is carried over is
/// indented, so it can't be mistaken for a line of its own.
#let code-text(lang, code, wraps) = {
  let source = raw(code, lang: if lang == "" { none } else { lang }, block: true)
  if not wraps { return source }
  show regex("\\S{24,}"): m => split-long(m.text)
  show raw.where(block: true): it => {
    for line in it.lines {
      block(width: 100%, above: 0.59em, below: 0.59em, par(hanging-indent: 2.4em, if line.text == "" { sym.zws } else { line.body }))
    }
  }
  source
}

#let code-label(lang-label, icon) = {
  if icon != none { logo(icon, size: 1.15em); h(0.5em) }
  lang-label
}

/// A frame of Terminal: a thin box with its title set into the top line.
#let titled-frame(title, right-title: none, body, stroke-color: auto, inset: (x: 1em, y: 0.85em), keep: false) = {
  let paint = if stroke-color == auto { pal.border } else { stroke-color }
  let tab(side, dx, it) = place(top + side, dx: dx, dy: -0.42em, box(fill: pal.page, inset: (x: 0.5em), it))
  block(width: 100%, breakable: not keep, stroke: 0.6pt + paint, {
    if title != none { tab(start, if cfg.rtl { -0.7em } else { 0.7em }, title) }
    if right-title != none { tab(end, if cfg.rtl { 0.7em } else { -0.7em }, right-title) }
    block(width: 100%, inset: inset, body)
  })
}

/// "keep" holds a short block together on one page.
#let codeblock(lang, code, title: none, name: none, icon: none, wraps: false, keep: false) = {
  let lang-label = if name != none { name } else if lang != "" { lang }
  let source = code-text(lang, code, wraps)
  let labelled = lang-label != none or title != none
  if academic {
    // A listing: hairlines above and below, its language in small type at the end of the first line.
    block(width: 100%, breakable: not keep, above: 1.15em, below: 1.15em, stroke: (y: 0.5pt + pal.border), {
      if labelled {
        block(sticky: true, width: 100%, below: 0pt, inset: (top: 0.55em),
          text(0.8em, fill: pal.muted, grid(columns: (1fr, auto),
            if title != none { emph(title) }, if lang-label != none { lang-label })))
      }
      block(width: 100%, above: 0pt, inset: (top: if labelled { 0.55em } else { 0.8em }, bottom: 0.8em), source)
    })
  } else if editorial {
    wide(wraps, block(width: 100%, breakable: not keep, above: 1.2em, below: 1.2em, fill: pal.code-bg, {
      if labelled {
        block(sticky: true, width: 100%, below: 0pt, inset: (x: 1em, top: 0.85em),
          text(font: label-font, 0.74em, weight: 600, fill: pal.muted, grid(columns: (1fr, auto), align: horizon,
            if lang-label != none { code-label(lang-label, icon) }, if title != none { title })))
      }
      block(width: 100%, above: 0pt, inset: (x: 1em, top: if labelled { 0.7em } else { 1em }, bottom: 1em), source)
    }))
  } else if terminal {
    block(width: 100%, above: 1.4em, below: 1.2em, titled-frame(
      if lang-label != none { text(0.86em, fill: pal.muted, lang-label) },
      right-title: if title != none { text(0.86em, fill: pal.muted, title) },
      keep: keep, source))
  } else {
    // Header: the language with its logo on the left, the block's title on the right.
    block(width: 100%, breakable: not keep, above: 0.95em, below: 0.95em, fill: pal.code-bg,
      stroke: 0.5pt + pal.border, radius: 6pt, {
        if labelled {
          block(sticky: true, width: 100%, below: 0pt, fill: pal.code-head, inset: (x: 10pt, y: 5pt), radius: (top: 6pt),
            text(0.74em, weight: 600, fill: pal.muted, font: if studio { mono } else { body-font }, grid(columns: (1fr, auto), align: horizon,
              if lang-label != none { code-label(lang-label, icon) }, if title != none { title })))
        }
        block(width: 100%, above: 0pt, inset: (x: 10pt, y: 8pt), source)
      })
  }
}

#let output-block(title, body, wraps: false, keep: false) = codeblock("", body, title: title, wraps: wraps, keep: keep)

#let math-block(eq) = block(width: 100%, above: 1.15em, below: 1.15em, breakable: false, eq)

#let img-block(img, w, h, caption: none, fill: none, small: false) = layout(size => {
  // Drawn diagrams (they have a fill) may use most of a page, so their labels stay readable.
  let max-h = page-of.height * if fill == none { 0.51 } else { 0.735 }
  let width = if w == none { size.width } else {
    let limit = if h == none or h == 0 { size.width } else { calc.min(size.width, max-h * w / h) }
    calc.min(w * 0.75pt, limit)
  }
  block(width: 100%, above: 1em, below: 1em, breakable: false, {
    align(if small { start } else { center }, box(radius: if themed { 0pt } else { 6pt }, clip: true,
      stroke: if academic and fill == none { none } else { 0.5pt + pal.border }, fill: fill, inset: if fill == none { 0pt } else { 8pt },
      img(width: if fill == none { width } else { calc.max(10pt, width - 16pt) })))
    if caption != none and caption != "" {
      v(3pt)
      align(center, text(0.8em, fill: pal.muted, font: if editorial { label-font } else { body-font }, caption))
    }
  })
})

#let attachment(name, meta) = block(above: 0.75em, below: 0.75em,
  if academic {
    text(0.94em, { emph(name); if meta != "" { text(fill: pal.muted, " (" + meta + ")") } })
  } else {
    box(fill: pal.subtle, stroke: if editorial { none } else { 0.5pt + pal.border }, radius: if themed { 0pt } else { 5pt }, inset: (x: 0.8em, y: 0.55em),
      text(0.9em, font: if editorial { label-font } else { body-font }, {
        "📎 "
        text(weight: 600, name)
        if meta != "" { text(fill: pal.muted, "  " + box(meta)) }
      }))
  })

#let notice(s) = block(above: 0.6em, below: 0.6em,
  text(0.84em, style: if rd.bold-emph or terminal { "normal" } else { "italic" }, fill: pal.muted, s))

#let reasoning-block(title, body) = {
  let heading = if title != none { title } else { cfg.labels.reasoning }
  if terminal {
    block(width: 100%, above: 1.2em, below: 1.2em, titled-frame(text(0.86em, fill: pal.muted, heading), inset: (x: 1em, y: 0.8em), {
      set text(0.92em, fill: pal.muted)
      body
    }))
  } else {
    block(width: 100%, breakable: true, above: 0.9em, below: 1.1em,
      fill: if themed { none } else { pal.reason-bg }, stroke: at-start((if academic { 0.5pt } else { 2pt }) + pal.quote),
      inset: (..at-ends(if themed { 1.1em } else { 10pt }, if themed { 0pt } else { 8pt }), y: if themed { 2pt } else { 8pt }),
      radius: if themed { 0pt } else { at-ends(0pt, 4pt) }, {
        set par(justify: false, first-line-indent: 0pt, spacing: rd.par-spacing)
        text(0.8em, weight: 700, fill: pal.muted, font: if editorial { label-font } else { body-font }, heading)
        parbreak()
        set text(0.9em, fill: pal.muted)
        body
      })
  }
}

#let document-block(title, body) = if academic {
  block(width: 100%, breakable: true, above: 1.3em, below: 1.3em, stroke: (y: 0.9pt + pal.text), inset: (y: 0.9em), {
    block(sticky: true, width: 100%, below: 0.8em, align(center, text(1.08em, weight: 700, title)))
    body
  })
} else if editorial {
  block(width: 100%, breakable: true, above: 1.5em, below: 1.5em, stroke: (top: 1.6pt + pal.text, bottom: 0.5pt + pal.border), inset: (top: 0.8em, bottom: 0.9em), {
    block(sticky: true, width: 100%, below: 0.8em, text(font: display, 1.3em, weight: 600, tracking: display-tracking(-0.005em), title))
    body
  })
} else if terminal {
  block(width: 100%, above: 1.4em, below: 1.4em, titled-frame(text(weight: 700, title), stroke-color: pal.muted, inset: (x: 1em, y: 1em), body))
} else {
  block(width: 100%, breakable: true, above: 1em, below: 1em,
    stroke: 0.6pt + pal.border, radius: 8pt, {
      block(sticky: true, width: 100%, below: 0pt, fill: pal.subtle, inset: (x: 12pt, y: 7pt), radius: (top: 8pt),
        text(0.9em, weight: 700, title))
      block(width: 100%, above: 0pt, inset: 12pt, body)
    })
}

#let sources-list(items) = block(width: 100%, above: 1.6em, below: 0.6em, {
  let title = cfg.labels.sources
  block(sticky: true, above: 0pt, below: 0.75em,
    if studio { studio-label(title) }
    else if terminal { text(weight: 700, fill: pal.accent, title) }
    else if academic { text(weight: 700, title) }
    else { text(0.74em, font: if editorial { label-font } else { body-font }, weight: 700, fill: pal.muted, tracking: label-tracking(0.06em), upper(title)) })
  set text(0.85em, font: if editorial { label-font } else { body-font })
  set par(justify: false, first-line-indent: 0pt)
  set enum(numbering: "[1]", body-indent: 0.8em) if academic
  enum(tight: true, ..items.map(((title, url, host)) => {
    link(url, title)
    if host != "" { text(fill: pal.faint, "  " + host) }
  }))
})

#let md-lead(body) = context block(sticky: true, width: 100%, above: calc.max(par.spacing.to-absolute(), 0.95em.to-absolute()), below: calc.max(par.spacing.to-absolute(), 0.7em.to-absolute()), body)
#let md-heading(level, body) = heading(level: level, outlined: false, bookmarked: level <= 3, body)

#let md-quote(body, brief: false) = if academic {
  block(width: 100%, breakable: true, above: 1em, below: 1em, inset: (x: 1.8em), text(0.96em, body))
} else if editorial and brief {
  // A short quotation is pulled out of the text.
  block(width: 100%, breakable: false, above: 1.4em, below: 1.4em, stroke: at-start(1.6pt + pal.accent), inset: at-start(1.1em),
    text(font: display, 1.32em, style: if rd.bold-emph { "normal" } else { "italic" }, { set par(leading: 0.5em); body }))
} else {
  block(width: 100%, breakable: true, above: 0.95em, below: 0.95em,
    stroke: at-start((if themed { 1.6pt } else { 2.5pt }) + if terminal or editorial { pal.accent } else { pal.quote }), inset: (..at-start(if themed { 1.1em } else { 10pt }), y: 3pt), {
      set text(fill: pal.muted)
      body
    })
}

#let md-rule() = if academic or editorial {
  block(width: 100%, above: 1.5em, below: 1.5em, align(center, line(length: if academic { 22% } else { 100% }, stroke: 0.5pt + pal.border)))
} else if terminal {
  block(above: 1.3em, below: 1.3em, line(length: 100%, stroke: (paint: pal.border, thickness: 0.7pt, dash: (3pt, 3pt))))
} else {
  block(above: 1.1em, below: 1.1em, line(length: 100%, stroke: 0.6pt + pal.border))
}

#let md-list(ordered: false, start: 1, tight: true, tasks: false, items) = if ordered {
  enum(start: start, tight: tight, ..items)
} else if tasks {
  list(tight: tight, marker: none, body-indent: 0pt, ..items)
} else {
  list(tight: tight, ..items)
}

/// The box hangs beside the words, so a long task lines up under its first word.
#let task-item(checked, body) = grid(columns: (auto, 1fr), column-gutter: if terminal { 0.6em } else { 0.5em },
  if terminal {
    text(fill: if checked { pal.accent } else { pal.faint }, if checked { "[x]" } else { "[ ]" })
  } else {
    box(baseline: 0.1em, width: 0.8em, height: 0.8em, stroke: 0.7pt + pal.muted, radius: if themed { 0pt } else { 1.5pt },
      if checked { place(center + horizon, text(0.7em, weight: 700, fill: pal.accent, "✓")) })
  },
  body,
)

/// Tables: ruled as in a journal (Academic), with a heavy top line and hairlines between rows
/// (Editorial), as psql prints them (Terminal), or boxed. "dense" is for many columns.
#let md-table(aligns, header, rows, columns: none, dense: false, split: false) = wide(dense, {
  set text(if dense { 0.8em } else { 0.9em })
  set par(justify: false, first-line-indent: 0pt, leading: if dense { 0.5em } else { 0.58em })
  set text(hyphenate: true) if dense
  set table.cell(breakable: split)
  let last = rows.len()
  let look = if academic {(
    stroke: (x, y) => (top: if y == 0 { 0.9pt + pal.text } else if y == 1 { 0.5pt + pal.text }, bottom: if y == last { 0.9pt + pal.text }),
    fill: none,
    inset: (x: 0.7em, y: 0.42em),
    head: c => text(weight: 700, c),
  )} else if editorial {(
    stroke: (x, y) => (top: if y == 0 { 1.4pt + pal.text } else if y == 1 { 0.7pt + pal.text } else { 0.5pt + pal.border }, bottom: if y == last { 0.5pt + pal.border }),
    fill: none,
    inset: (x: 0.65em, y: 0.6em),
    head: c => text(0.88em, font: label-font, weight: 600, c),
  )} else if terminal {(
    stroke: (x, y) => (..at-start(if x > 0 { 0.6pt + pal.border }), top: if y == 1 { 0.6pt + pal.muted }),
    fill: none,
    inset: (x: 0.9em, y: 0.42em),
    head: c => text(weight: 700, fill: pal.accent, c),
  )} else {(
    stroke: (x, y) => 0.5pt + pal.border,
    fill: (x, y) => if y == 0 { pal.subtle },
    inset: (x: 0.6em, y: 0.5em),
    head: c => text(weight: 700, c),
  )}
  let auto-align = if cfg.rtl { right } else { left }
  let drawn = table(
    columns: if columns == none { aligns.len() } else { columns },
    align: (x, y) => if aligns.at(x) == auto { auto-align } else { aligns.at(x) },
    stroke: look.stroke, fill: look.fill, inset: look.inset,
    table.header(..header.map(look.head)),
    ..rows.flatten(),
  )
  block(width: 100%, breakable: true, above: 1.2em, below: 1.2em, if academic { align(center, drawn) } else { drawn })
})

/// A table whose columns don't fit the page (many columns on a phone page, or large text): each row
/// becomes a short list of its own, with the column titles beside the values.
#let md-records(header, rows) = block(width: 100%, breakable: true, above: 1.2em, below: 1.2em, {
  set text(0.9em)
  set par(justify: false, first-line-indent: 0pt, leading: 0.5em)
  for (i, row) in rows.enumerate() {
    block(width: 100%, breakable: false, above: 0pt, below: 0pt, inset: (y: 0.75em),
      stroke: (top: if i == 0 { (if themed { 1pt } else { 0.6pt }) + if themed { pal.text } else { pal.border } } else { 0.5pt + pal.border }, bottom: if i + 1 == rows.len() { 0.5pt + pal.border }), {
        for (k, value) in row.enumerate() {
          if k == 0 { block(above: 0pt, below: 0.6em, sticky: true, text(weight: 700, value)) }
          else if value != "" {
            block(above: 0pt, below: 0.55em, grid(columns: (36%, 1fr), column-gutter: 0.8em, align: start,
              text(0.9em, fill: pal.muted, header.at(k)), value))
          }
        }
      })
  }
})

#let md-footnote(label, body) = block(above: 0.5em, text(0.85em, fill: pal.muted, {
  super(label)
  " "
  body
}))

// ---------- turns ----------

/// The question itself, when it is short: Editorial sets it large and Academic in italics.
#let brief-question(body) = if editorial {
  set text(font: display, size: if phone { 1.28em } else { 1.5em }, weight: 600, tracking: display-tracking(-0.004em))
  set par(leading: 0.46em, spacing: 0.75em)
  show strong: it => it.body
  body
} else if academic and not rd.bold-emph {
  set text(style: "italic")
  body
} else { body }

/// Terminal and Editorial name the asker and the assistant in their own colours.
#let role-color(role) = if role == "user" { pal.user-accent } else { pal.accent }

#let role-header(role, label, time, model, n) = {
  let user = role == "user"
  let accent = role-color(role)
  let facts = dotted((model, time))
  set text(size: rd.size, weight: 400, fill: pal.text)
  let above = if rd.separate-turns { 2.4em } else { 1.9em }
  let divider(stroke) = if rd.separate-turns {
    line(length: 100%, stroke: stroke)
    v(0.6em)
  }
  if plain {
    // Plain, predictable label: no avatar, no colour.
    block(sticky: true, above: above, below: 0.8em, {
      divider(0.6pt + pal.border)
      text(font: label-font, 1.05em, weight: 700, label + ":")
      h(0.6em)
      text(0.85em, fill: pal.faint, facts)
    })
  } else if academic {
    // Each question is numbered and opens under a hairline, like a section.
    block(sticky: true, above: if user { 2.1em } else { 1.5em }, below: 0.85em, {
      if user or rd.separate-turns {
        line(length: 100%, stroke: 0.4pt + pal.border)
        v(0.55em)
      }
      grid(columns: (auto, 1fr), column-gutter: 1em, align: (start, end),
        {
          if user and n != none { text(weight: 700, str(n)); h(0.75em) }
          text(1.06em, tracking: label-tracking(0.045em), smallcaps(label))
        },
        text(0.86em, fill: pal.faint, style: if rd.bold-emph { "normal" } else { "italic" }, facts))
    })
  } else if editorial {
    let name = {
      if not user { logo(cfg.site-icon, size: 1.05em); h(0.45em) }
      text(font: label-font, 0.86em, weight: 700, fill: accent, label)
    }
    let small = text(font: label-font, 0.74em, fill: pal.faint, (model, time).filter(x => x != none).map(fact).join(linebreak()))
    let hairline = if user or rd.separate-turns { line(length: 100%, stroke: 0.5pt + if user { pal.text } else { pal.border }) }
    if names-column > 0pt {
      // The name stands in the margin, beside the first line.
      let shift = if cfg.rtl { names-column } else { -names-column }
      block(sticky: true, width: 100%, above: if user { 2.6em } else { 2.1em }, below: 0pt, height: if user { 1.15em } else { 0pt }, {
        if hairline != none { place(top + start, dx: shift, box(width: 100% + names-column, hairline)) }
        place(top + start, dx: shift, dy: if user { 1.15em + 0.36em } else { 0.07em }, box(width: page-of.aside, {
          set par(leading: 0.45em, justify: false)
          set align(start)
          name
          if small != [] { linebreak(); small }
        }))
      })
    } else {
      block(sticky: true, width: 100%, above: if user { 2.2em } else { 1.7em }, below: 0.95em, {
        if hairline != none { hairline; v(0.35em) }
        name
        h(0.8em)
        text(font: label-font, 0.74em, fill: pal.faint, facts)
      })
    }
  } else if terminal {
    // A line across the page with the name set into it.
    block(sticky: true, above: if user { 2.4em } else { 1.8em }, below: 1.3em, {
      let rule = pdf.artifact(line(length: 100%, stroke: 0.6pt + if user { accent } else { pal.border }))
      grid(columns: if facts == none { (1.1em, auto, 1fr) } else { (1.1em, auto, 1fr, auto) }, column-gutter: 0.6em, align: horizon,
        rule,
        text(weight: 700, fill: accent, label),
        rule,
        ..if facts != none { (text(0.86em, fill: pal.faint, facts),) })
    })
  } else if studio {
    block(sticky: true, above: above, below: 0.8em, {
      divider(0.6pt + pal.border)
      grid(
        columns: (auto, 1fr), column-gutter: 0.9em, align: horizon,
        text(1.35em, studio-label(label, fill: if user { pal.muted } else { pal.text })),
        text(font: mono, 0.8em, fill: pal.faint, facts),
      )
    })
  } else {
    let avatar = pdf.artifact(if user {
      box(width: 2.3em, height: 2.3em, radius: 50%, fill: pal.user-avatar,
        align(center + horizon, image(cfg.user-icon, width: 1.2em)))
    } else {
      box(width: 2.3em, height: 2.3em, radius: 0.65em, fill: pal.avatar-bg, stroke: 0.5pt + pal.border,
        align(center + horizon, image(cfg.site-icon, width: 1.42em)))
    })
    block(sticky: true, above: above, below: 0.8em, {
      divider(0.6pt + pal.border)
      grid(
        columns: (auto, auto, 1fr), column-gutter: 0.75em, align: horizon,
        avatar,
        text(font: display, 1.32em, weight: 600, tracking: display-tracking(0em), fill: accent, label),
        text(0.85em, fill: pal.faint, facts),
      )
    })
  }
}

/// "n" numbers the questions; "clear" keeps the first block of the message below a name in the margin.
#let turn(role: "assistant", label: "", bookmark: "", time: none, model: none, n: none, clear: false, body) = {
  // Only questions go in the contents page; every message is a PDF bookmark.
  heading(level: 1, outlined: role == "user", bookmarked: true,
    supplement: role-header(role, label, time, model, n), bookmark)
  if clear and editorial and not plain and names-column > 0pt { v(2.6em) }
  if role != "user" or (editorial and not plain) {
    block(width: 100%, breakable: true, body)
  } else if themed {
    block(width: 100%, breakable: true, inset: if plain { 0pt } else if academic { (x: if phone { 0pt } else { 1.6em }) } else { (x: 1.7em) }, body)
  } else {
    block(width: 100%, breakable: true, fill: pal.user-bg, radius: if studio { 6pt } else { 8pt },
      stroke: if studio { 0.5pt + pal.border } else { none }, inset: (x: 1.1em, y: 0.95em), body)
  }
}

// ---------- document ----------

/// The page header and footer: a running title and page numbers, placed as each look has them.
#let page-number(both: true) = counter(page).display(if both { "1 / 1" } else { "1" }, both: both)
#let running-header = context if here().page() > 1 {
  if academic {
    set text(0.84em, fill: pal.muted)
    grid(columns: (1fr, auto), align: (start, end), emph(cfg.title-short), page-number(both: false))
    v(-0.3em)
    line(length: 100%, stroke: 0.4pt + pal.border)
  } else if not editorial and not terminal {
    set text(0.74em, fill: pal.faint)
    set text(font: mono, 0.92em) if studio
    grid(columns: (1fr, auto), column-gutter: 1.5em, align: horizon, cfg.title-short,
      if plain { cfg.source-label } else { logo(cfg.site-icon, size: 1.05em); h(0.4em); cfg.source-label })
    v(-3pt)
    line(length: 100%, stroke: 0.4pt + pal.border)
  }
}
#let running-footer = context {
  if academic {
    if here().page() == 1 { align(center, text(0.84em, fill: pal.muted, page-number(both: false))) }
  } else if editorial {
    // The folio: the page number and the running title, from the outer edge.
    pad(..at-start(-names-column), {
      line(length: 100%, stroke: 0.5pt + pal.border)
      v(-0.35em)
      set text(font: label-font, 0.76em, fill: pal.faint)
      grid(columns: if names-column > 0pt { (names-column, 1fr, auto) } else { (2.4em, 1fr, auto) }, align: (start, start, end),
        text(weight: 700, fill: pal.text, page-number(both: false)), if here().page() > 1 { cfg.title-short }, cfg.source-label)
    })
  } else if terminal {
    // A status line, as editors have it.
    set text(0.8em, fill: pal.muted)
    block(width: 100%, fill: pal.code-head, inset: (x: 0.8em, y: 0.55em), grid(columns: (auto, 1fr, auto), column-gutter: 1.5em, align: (start, start, end),
      text(weight: 700, fill: pal.accent, cfg.source-label), if here().page() > 1 { cfg.title-short }, page-number()))
  } else {
    set text(0.74em, fill: pal.faint)
    set text(font: mono, 0.92em) if studio
    align(center, page-number())
  }
}

#let cover-title(size, weight, tracking: 0em, leading: 0.32em, align-to: start) = {
  let scale = if phone { 0.72 } else { 1 }
  show title: it => text(font: display, size: size * scale, weight: weight, tracking: display-tracking(tracking), hyphenate: false, it.body)
  // Letters of these scripts reach further above and below the line than Latin ones.
  let tall = cfg.lang in ("ar", "he", "hi", "bn", "pa", "gu", "ta", "te", "kn", "ml", "th")
  set par(leading: if tall { leading + 0.18em } else { leading }, justify: false)
  // The title element is tagged as the document title in the PDF structure.
  balanced(title(cfg.title), align-to: align-to)
}

#let cover-link(size: 0.83em) = if cfg.url != none { link(cfg.url, text(size: size, pieces(..cfg.url-pieces))) }

#let cover = {
  set par(justify: false)
  set text(hyphenate: false)
  if academic {
    // The assistant's mark over the title, as a publisher sets its device; then the facts, centred.
    block(width: 100%, above: 0pt, below: 2em, align(center, {
      if not plain { block(below: 1.3em, above: if phone { 0.4em } else { 1.6em }, logo(cfg.site-icon, size: 1.9em)) }
      block(below: 1.7em, cover-title(1.42em, 400, leading: 0.44em, align-to: center))
      block(below: 0.75em, text(1.08em, tracking: label-tracking(0.045em), smallcaps(dotted(cfg.facts.slice(0, 1 + cfg.model-facts)))))
      block(below: 0.7em, text(0.9em, fill: pal.muted, dotted(cfg.facts.slice(1 + cfg.model-facts))))
      cover-link(size: 0.8em)
    }))
  } else if editorial {
    block(width: 100%, above: 0pt, below: 2.6em, pad(..at-start(-names-column), {
      line(length: 100%, stroke: 2.4pt + pal.text)
      v(-0.35em)
      set text(font: label-font)
      grid(columns: (1fr, auto), align: (start, end),
        text(0.86em, weight: 700, fill: pal.accent, { if not plain { logo(cfg.site-icon, size: 1.15em); h(0.5em) }; cfg.source-label }),
        text(0.8em, fill: pal.muted, cfg.facts.last()))
      v(if phone { 1.4em } else { 3em })
      block(below: 2em, cover-title(2.1em, 600, tracking: -0.012em, leading: 0.26em))
      text(0.86em, fill: pal.muted, dotted(cfg.facts.slice(1, cfg.facts.len() - 1)))
      if cfg.url != none { linebreak(); cover-link(size: 0.8em) }
    }))
  } else if terminal {
    // The assistant's mark beside the facts, as system-information tools print them.
    let lines = (..cfg.facts.slice(0, 1 + cfg.model-facts), dotted(cfg.facts.slice(1 + cfg.model-facts)))
    let mark = if plain or phone { none } else { logo(cfg.site-icon, size: 4.6em) }
    block(width: 100%, above: 0pt, below: 2em, grid(columns: if mark == none { (1fr,) } else { (auto, 1fr) }, column-gutter: 1.8em, ..if mark != none { (mark,) }, {
      block(below: 1.1em, cover-title(1.05em, 700, leading: 0.5em))
      block(above: 0pt, below: 1.1em, line(length: 100%, stroke: (paint: pal.muted, thickness: 0.7pt, dash: (3pt, 3pt))))
      set par(leading: 0.6em)
      for (i, line) in lines.enumerate() {
        if i > 0 { linebreak() }
        if i == 0 { text(weight: 700, fill: pal.accent, line) } else { text(fill: pal.muted, line) }
      }
      if cfg.url != none { linebreak(); cover-link(size: 1em) }
    }))
  } else {
    block(width: 100%, below: 1.4em, {
      if not plain {
        block(below: 1.5em, {
          logo(cfg.site-icon, size: 1.25em)
          h(0.5em)
          if studio { studio-label(cfg.source-label) } else { text(0.78em, weight: 600, fill: pal.accent, tracking: 0.1em, upper(cfg.source-label)) }
        })
      }
      block(below: 1.8em, cover-title(2.2em, 700, tracking: -0.008em))
      text(size: 0.88em, fill: pal.muted, dotted(cfg.facts))
      if cfg.url != none { linebreak(); cover-link() }
    })
  }
}

/// The questions with their page numbers.
#let contents = block(width: 100%, below: 1.8em, {
  let questions = heading.where(level: 1, outlined: true)
  set par(justify: false, first-line-indent: 0pt)
  // The heading is drawn here: level-1 headings are message headers in this template.
  block(sticky: true, below: 0.9em, {
    let title = cfg.labels.questions
    if academic { block(width: 100%, align(center, text(1.1em, weight: 700, title))) }
    else if editorial { text(font: label-font, 0.86em, weight: 700, title) }
    else if terminal { text(weight: 700, fill: pal.accent, title) }
    else { text(size: 1.15em, weight: 700, title) }
  })
  show outline.entry: it => {
    // The bookmark says who is speaking; here every line is a question.
    let words = {
      show regex("\\S{18,}"): m => split-long(m.text)
      it.element.body.text.slice(cfg.labels.you.len() + 2)
    }
    let n = context query(questions.before(it.element.location())).len()
    let dots = if editorial { none } else { box(width: 1fr, inset: (x: 0.5em), pdf.artifact(repeat(gap: 0.35em, text(fill: pal.faint, "."))) ) }
    block(width: 100%, above: 0.72em, below: 0.72em, stroke: if editorial { (top: 0.5pt + pal.border) }, inset: if editorial { (top: 0.6em) } else { 0pt },
      link(it.element.location(), text(fill: pal.text, 0.94em, grid(columns: (1.9em, 1fr, auto), column-gutter: 0.4em, align: (start, start, end + bottom),
        text(fill: pal.faint, number-width: "tabular", n), { words; dots }, text(fill: pal.muted, number-width: "tabular", it.page())))))
  }
  outline(title: none, target: heading.where(level: 1), depth: 1, indent: 0pt)
})

#let doc(body) = {
  set document(title: cfg.title, author: "Chat2PDF", keywords: (cfg.source-label, "conversation"))
  // Lines are measured by the letters of the main font, so an emoji or another script does not push them apart.
  set text(font: body-font, size: rd.size, fill: pal.text, lang: cfg.lang, top-edge: rd.cap,
    tracking: rd.tracking, spacing: rd.spacing, hyphenate: if cfg.justify { true } else { auto })
  set page(
    width: page-of.width,
    height: page-of.height,
    fill: pal.page,
    margin: (..at-ends(page-of.start, page-of.end), top: page-of.top, bottom: page-of.bottom),
    header: running-header,
    header-ascent: if phone { 9pt } else { 30% },
    footer: running-footer,
    footer-descent: if phone { 9pt } else if editorial or terminal { 38% } else { 30% },
  )
  // The serif looks indent new paragraphs instead of spacing them, as books do.
  let indented = serif and not plain and cfg.justify and not phone
  set par(leading: rd.leading, spacing: if indented { rd.leading } else { rd.par-spacing }, justify: cfg.justify and not phone,
    first-line-indent: if indented { 1.3em } else { 0pt })
  set list(indent: 2pt, body-indent: 0.6em)
  set enum(indent: 2pt, body-indent: 0.6em)
  set list(marker: ([•], [–])) if academic
  set list(marker: (text(fill: pal.accent, "–"), text(fill: pal.faint, "–")), body-indent: 0.7em) if editorial
  set list(marker: (text(fill: pal.accent, "-"), text(fill: pal.faint, "-")), indent: 0pt, body-indent: 0.8em) if terminal
  set enum(numbering: n => text(fill: pal.accent, weight: if terminal { 700 } else { 400 }, str(n) + "."), body-indent: 0.7em) if editorial or terminal
  show list: set block(above: 0.85em, below: 0.85em) if indented
  show enum: set block(above: 0.85em, below: 0.85em) if indented
  // Typst sets code at 0.8 of the text around it, and the sizes multiply. The top edge puts code on
  // the baseline of the words beside it, in a table cell of its own as well.
  show raw: set text(font: mono, size: rd.code-inline / 0.8 * 1em, top-edge: rd.cap / rd.code-inline, tracking: 0pt, spacing: 100%)
  show raw.where(block: true): set text(size: rd.code-block / rd.code-inline * 1em, top-edge: 0.73em)
  show raw.where(block: true): set par(leading: 0.59em, justify: false, first-line-indent: 0pt)
  set raw(theme: "/themes/dark.tmTheme") if dark and not plain
  // Minimal design: code without syntax colours.
  set raw(theme: "/themes/mono.tmTheme") if plain or (themed and hc)
  // The look's own syntax colours.
  set raw(theme: "/themes/look.tmTheme") if cfg.syntax
  show math.equation: set text(font: (cfg.fonts.math, "New Computer Modern Math", "Twitter Color Emoji", ..cfg.extra-fonts), tracking: 0pt)
  show link: set text(fill: pal.link)
  show link: it => if hc { underline(it) } else { it }
  // Bold instead of italics, which is harder to read for many dyslexic readers.
  show emph: it => if rd.bold-emph { strong(it.body) } else { it }
  show heading: it => {
    if it.level == 1 { it.supplement } else {
      // Levels are renumbered to nest under the message (see nestHeadings), so an answer's top heading is level 2.
      let at = calc.min(it.level - 2, 4)
      let size = (if editorial { (1.5em, 1.18em, 1.02em, 1em, 1em) } else if academic { (1.24em, 1.1em, 1.02em, 1em, 1em) } else if terminal { (1.12em, 1em, 1em, 1em, 1em) } else { (1.27em, 1.12em, 1.03em, 1em, 1em) }).at(at)
      // A wrapped heading keeps its lines together, and stays clearly apart from the text below.
      block(sticky: true, above: calc.max(if editorial { 1.75 } else if themed { 1.6 } else { 1.3 }, rd.par-spacing.em + 0.35) * 1em, below: calc.max(if themed { 0.95 } else { 0.85 }, rd.par-spacing.em * 0.8) * 1em, {
        set par(leading: 0.55em, justify: false, first-line-indent: 0pt)
        if terminal and not plain {
          // Markdown's own marks, for the eye only.
          pdf.artifact(text(size: size, weight: 700, fill: pal.faint, "#" * calc.min(it.level - 1, 4) + " "))
          text(size: size, weight: 700, fill: if at == 0 { pal.accent } else { pal.text }, it.body)
        } else if editorial and at >= 1 and cfg.fonts.own {
          text(font: label-font, size: size * 0.94, weight: 700, it.body)
        } else if academic and at >= 2 and not rd.bold-emph {
          text(size: size, weight: 400, style: "italic", it.body)
        } else {
          text(font: display, size: size, weight: if editorial and cfg.fonts.own { 600 } else { 700 }, tracking: display-tracking(0em), it.body)
        }
      })
    }
  }

  cover
  // With message separators on, the first separator already closes the cover.
  if cfg.contents { contents }
  if not rd.separate-turns and not (themed and not plain) { line(length: 100%, stroke: 0.6pt + pal.border) }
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

/** A look's own syntax colours. */
export function lookTmTheme(palette: { raised: string; ink: string }, syntax: string[][]): string {
  return tmTheme('Chat2PDF look', palette.raised, palette.ink, syntax);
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
