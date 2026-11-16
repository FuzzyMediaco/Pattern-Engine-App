/* Pattern Engine — local-first design workspace. No AI calls, trackers or external assets. */
(() => {
  "use strict";
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const STORE = "pattern-engine-studio-v1";
  // Original Miette palette, used only for local concept illustrations.
  const PALETTE = {
    Petal: { base: "#d1a7b4", light: "#ebccd5", dark: "#b58d9f" },
    Mauve: { base: "#b59eb8", light: "#d4c3d6", dark: "#98819f" },
    Oat: { base: "#d7c5b5", light: "#f0e3d4", dark: "#b6a08f" },
  };
  const IDS = [
    "elastic_pants",
    "circle_skirt",
    "gathered_skirt",
    "aline_skirt",
    "boxy_top",
    "tote",
    "envelope_pillow",
  ];
  const PERSONAS = [
    {
      value: 1,
      name: "First stitches",
      icon: "✧",
      text: "One action at a time, with sewing terms explained.",
    },
    {
      value: 3,
      name: "Beginner",
      icon: "✧✧",
      text: "Clear steps, with new terms explained as you go.",
    },
    {
      value: 5,
      name: "Confident",
      icon: "✦",
      text: "Standard sewing terms, with abbreviations introduced.",
    },
    {
      value: 7,
      name: "Advanced",
      icon: "✦✧",
      text: "Grouped steps and fit notes, with less explanation.",
    },
    {
      value: 9,
      name: "Expert",
      icon: "✦✦",
      text: "A concise order of operations in sewing shorthand.",
    },
  ];
  const ICONS = {
    spark:
      '<path d="m12 3 2.7 6.3L21 12l-6.3 2.7L12 21l-2.7-6.3L3 12l6.3-2.7z"/>',
    photo:
      '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
    builder:
      '<path d="M5 3h6v7H4V4a1 1 0 0 1 1-1zm9 0h6v7h-6zM4 13h7v8H4zm10 0h6v8h-6z"/>',
    chat: '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 3v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM7 9h10M7 13h6"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
    send: '<path d="m3 3 18 9-18 9 4-9zm4 9h14"/>',
    studio: '<path d="M4 8h16v12H4zM8 8V4h8v4M4 12h16"/>',
  };
  const icon = (name) =>
    `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.spark}</svg>`;
  const S = {
    catalog: null,
    route: "home",
    project: "gathered_skirt",
    units: "in",
    level: 3,
    paper: "letter",
    fabric_width: 44,
    name: "",
    measurements: {},
    options: {},
    notes: "",
    sample: false,
    revision: 0,
    photo: null,
    photoName: "",
    photoPreserve: "",
    photoChange: "",
    photoDraft: "gathered_skirt",
    photoGuesses: null,
    photoClassifying: false,
    photoVisionNote: "",
    quiz: { step: 0, answers: {} },
    chat: [],
    studio: [],
    storageError: "",
    generation: null,
    result: null,
    error: "",
    color: "Petal",
    solid: false,
    workspaceTab: "design",
    preview: null,
    previewLoading: false,
    previewError: "",
    currentStudioId: null,
    photoKeep: [],
    routeHistory: [],
    navigatingBack: false,
  };
  let toastTimer,
    namingAction = null;
  function project(id = S.project) {
    return S.catalog.projects.find((p) => p.id === id);
  }
  function round(n) {
    return Math.round(n * 10000) / 10000;
  }
  function displayed(n) {
    return S.units === "cm" ? round(n * 2.54) : n;
  }
  function inInches(n) {
    return S.units === "cm" ? Number(n) / 2.54 : Number(n);
  }
  function defaultOptions(p) {
    return Object.fromEntries(
      p.options.map((o) => [
        o.key,
        o.length ? displayed(o.default) : o.default,
      ]),
    );
  }
  function opts() {
    if (!S.options[S.project]) S.options[S.project] = defaultOptions(project());
    return S.options[S.project];
  }
  function art(id = S.project, values = null, compact = false) {
    const p = project(id),
      raw = values || (id === S.project ? opts() : defaultOptions(p));
    const normalized = { ...raw };
    p.options.forEach((o) => {
      if (o.type === "number") normalized[o.key] = Number(normalized[o.key]);
      if (o.length && normalized[o.key] !== "")
        normalized[o.key] = inInches(normalized[o.key]);
    });
    return window.PatternArt
      ? tintArt(window.PatternArt(id, normalized, compact), S.color)
      : "";
  }
  function tintArt(svg, color = "Petal") {
    const palette = PALETTE[color] || PALETTE.Petal;
    return svg
      .replaceAll("#e7ced8", palette.base)
      .replaceAll("#d8b8c8", palette.dark)
      .replaceAll("#f4e5eb", palette.light);
  }
  function colorPicker() {
    return `<div class="color-intent"><div class="between"><span class="field-label">A little color</span><div class="color-swatches" role="group" aria-label="Illustration color">${Object.entries(
      PALETTE,
    )
      .map(
        ([name, p]) =>
          `<button type="button" class="color-swatch" data-color="${name}" aria-label="${name} color intention" aria-pressed="${S.color === name}"><span style="background:${p.base}"></span></button>`,
      )
      .join(
        "",
      )}</div></div><p class="small muted">${esc(S.color)} · illustration and saved inspiration only. Color does not change the cutting pattern.</p></div>`;
  }
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 4500);
  }
  function changed() {
    S.revision += 1;
    S.error = "";
    S.preview = null;
    S.previewError = "";
    if (S.result) {
      URL.revokeObjectURL(S.result.url);
      S.result = null;
    }
  }
  function setProject(id, options = null) {
    if (!IDS.includes(id)) return;
    changed();
    S.project = id;
    S.name = "";
    S.currentStudioId = null;
    S.workspaceTab = "design";
    if (options) S.options[id] = { ...defaultOptions(project(id)), ...options };
    opts();
  }
  function navigate(route, focus = true) {
    if (location.hash === "#" + route) render(focus);
    else location.hash = route;
  }
  function heading(eyebrow, title, text, back = true) {
    return `<header class="page-heading">${back ? '<button class="back-link" data-action="go-back">← Back to your idea</button>' : ""}<span class="eyebrow">${esc(eyebrow)}</span><h1>${title}</h1>${text ? `<p class="lede">${esc(text)}</p>` : ""}</header>`;
  }
  function button(label, action, cls = "primary", extra = "") {
    return `<button type="button" class="button ${cls}" ${action} ${extra}>${label}</button>`;
  }
  function projectCards(ids, cls = "collection") {
    return `<div class="${cls}">${ids
      .map((id) => {
        const p = project(id);
        return `<button class="pattern-card glass" data-choose="${id}"><div class="pattern-thumb">${art(id)}</div><div class="pattern-card-body"><span class="badge">Parametric draft</span><h3>${esc(p.name)}</h3><p>${id === "tote" ? "A useful little everyday make" : id === "envelope_pillow" ? "A softer corner of home" : "Made to your measurements"}</p></div></button>`;
      })
      .join("")}</div>`;
  }
  function home() {
    return `<section class="hero"><div class="hero-copy"><span class="eyebrow hero-eyebrow">${icon("spark")} Your next “I made this.”</span><h1>Patterns that<br>feel like <em>you.</em></h1><p class="lede">A picture, a daydream, a tiny what-if.<br>Let’s make room for something only you could make.</p></div><div class="hero-stage"><div class="pattern-peek"><small>A LITTLE INSPIRATION</small>${art("boxy_top")}</div><div class="fashion-window">${art("gathered_skirt")}</div><span class="float-chip top">${icon("builder")} Your shape. Your measurements.</span><span class="float-chip bottom">${icon("spark")} One idea. Your own pace.</span><span class="float-spark">✧</span></div>${button("Find my next make " + icon("arrow"), 'data-route="quiz"', "primary full-width")}<p class="hero-foot">♡ No idea needed. Just a little curiosity.</p></section><section aria-labelledby="start-heading"><div class="section-heading"><h2 id="start-heading">Where shall we start?</h2><p>Four ways to find your next make</p></div><div class="route-grid">${[
      {
        route: "quiz",
        icon: "spark",
        title: "Find my idea",
        text: "A few little questions. Three thoughtful places to start.",
        link: "Take the quiz",
      },
      {
        route: "photo",
        icon: "photo",
        title: "Bring a reference",
        text: "Upload a garment photo. Local vision suggests the closest draft.",
        link: "Add a photo",
      },
      {
        route: "builder",
        icon: "builder",
        title: "Build it your way",
        text: "Choose a shape. Play with the details. Make it feel like you.",
        link: "Open the builder",
      },
      {
        route: "chat",
        icon: "chat",
        title: "Talk it through",
        text: "A practical, offline sewing guide to help you choose.",
        link: "Meet your guide",
      },
    ]
      .map(
        (c) =>
          `<button class="route-card glass" data-route="${c.route}"><span class="route-icon">${icon(c.icon)}</span><h3>${c.title}</h3><p>${c.text}</p><span class="card-link">${c.link}<span aria-hidden="true">↗</span></span></button>`,
      )
      .join(
        "",
      )}</div><div class="trust-row"><span>Seven real pattern drafts</span><span>Your measurements, your pace</span><span>Scale-checked printable PDFs</span></div></section><section><div class="section-heading"><h2>A few lovely beginnings</h2><button class="text-button" data-route="builder">See all seven <span>↗</span></button></div>${projectCards(["gathered_skirt", "tote", "boxy_top"])}</section><p class="bottom-note">A little idea. A little courage. Something entirely you.<br>Computationally checked drafts. Sew a test version before cutting your favourite fabric.</p>`;
  }

  const CATEGORIES = [
    {
      value: "clothing",
      label: "Clothing",
      help: "Something to wear, made your way",
    },
    {
      value: "accessories",
      label: "Accessories",
      help: "Useful things for everyday adventures",
    },
    {
      value: "gifts",
      label: "Gifts",
      help: "A little something made with love",
    },
    {
      value: "home",
      label: "Home & decor",
      help: "Make your space feel more like you",
    },
  ];
  const KINDS = {
    clothing: ["Skirts", "Tops", "Pants or shorts", "Dresses", "Jackets"],
    accessories: ["Bags", "Pouches", "Hats", "Scrunchies"],
    gifts: [
      "Pillows",
      "Everyday bags",
      "Stuffed animals",
      "Baby gifts",
      "Keepsakes",
    ],
    home: ["Pillow covers", "Curtains", "Quilts", "Baskets", "Table linens"],
  };
  function quizQuestions() {
    const a = S.quiz.answers,
      cat = a.category || "clothing";
    return [
      {
        key: "category",
        title: "What would you love to make?",
        help: "Start with a world of possibilities.",
        choices: CATEGORIES,
      },
      {
        key: "kind",
        title:
          cat === "clothing"
            ? "What’s missing from your wardrobe?"
            : cat === "gifts"
              ? "What kind of gift feels right?"
              : cat === "home"
                ? "Which corner shall we make cosier?"
                : "What would you reach for every day?",
        help: "We’ll be clear if your idea needs a draft we don’t have yet.",
        choices: KINDS[cat].map((v) => ({ value: v, label: v })),
      },
      {
        key: "mood",
        title:
          cat === "clothing"
            ? "How should it feel?"
            : "What kind of everyday life is it for?",
        help: "Saved as inspiration notes for your project.",
        choices: (cat === "clothing"
          ? ["Easy & relaxed", "Clean & simple", "Full of movement"]
          : [
              "A practical everyday staple",
              "A soft, thoughtful detail",
              "Something a little special",
            ]
        ).map((v) => ({ value: v, label: v })),
      },
      {
        key: "fabric",
        title: "What fabric are you imagining?",
        help: "These drafts are designed for woven fabric. Fabric choice changes the finish, not the generated geometry.",
        choices: [
          {
            value: "cotton",
            label: "Crisp cotton",
            help: "Stable and easy to work with",
          },
          {
            value: "linen",
            label: "Linen or linen blend",
            help: "Soft structure, natural texture",
          },
          {
            value: "canvas",
            label: "Canvas or heavier woven",
            help: "Best for bags and home projects",
          },
          {
            value: "unsure",
            label: "Help me choose",
            help: "Start with the pattern’s materials guide",
          },
        ],
      },
      {
        key: "experience",
        title: "Where are you in your sewing story?",
        help: "This changes instruction detail, never the pattern geometry.",
        choices: PERSONAS.map((p) => ({
          value: String(p.value),
          label: p.name,
          help: p.text,
        })),
      },
      {
        key: "detail",
        title:
          cat === "clothing"
            ? "Which little detail speaks to you?"
            : "What matters in the details?",
        help: "We’ll offer only details supported by the selected draft.",
        choices: (cat === "clothing"
          ? [
              "Pockets, please",
              "An easy pull-on shape",
              "A neat, shaped finish",
            ]
          : [
              "A simple finish",
              "Room for daily essentials",
              "A soft finishing touch",
            ]
        ).map((v) => ({ value: v, label: v })),
      },
      {
        key: "scale",
        title:
          cat === "clothing"
            ? "How much of a statement?"
            : "What size of make feels right?",
        help: "You can enter exact dimensions in the workspace.",
        choices: (cat === "clothing"
          ? [
              "A shorter, lighter make",
              "An everyday length",
              "A longer, roomier make",
            ]
          : ["Small & sweet", "An everyday size", "A little more generous"]
        ).map((v) => ({ value: v, label: v })),
      },
      {
        key: "priority",
        title: "What would make this a happy project?",
        help: "No promised sewing times—everyone makes at their own pace.",
        choices: [
          {
            value: "simple",
            label: "Keep it simple",
            help: "Fewer details, a gentler starting point",
          },
          {
            value: "useful",
            label: "Make something useful",
            help: "A piece that earns its place",
          },
          {
            value: "learn",
            label: "Learn something new",
            help: "A little room to stretch my skills",
          },
        ],
      },
      {
        key: "finish",
        title: "And the finishing feeling?",
        help: "Saved as inspiration in your project notes. Colour is not part of the cutting pattern.",
        choices: [
          {
            value: "quiet",
            label: "Quiet & timeless",
            help: "Solids, natural textures, simple details",
          },
          {
            value: "playful",
            label: "A little playful",
            help: "Prints, contrast and personality",
          },
          {
            value: "decide",
            label: "I’ll decide as I go",
            help: "Leave room for the fabric to lead",
          },
        ],
      },
    ];
  }
  function quiz() {
    if (S.quiz.step >= 9) return quizResults();
    const q = quizQuestions()[S.quiz.step];
    return `<div class="narrow">${heading("Find your next make", "A little about <em>you.</em>", "Nine thoughtful questions, then three supported starting points.")}<section class="quiz-panel glass"><div class="quiz-progress" aria-label="Question ${S.quiz.step + 1} of 9">${Array.from({ length: 9 }, (_, i) => `<span class="${i <= S.quiz.step ? "done" : ""}"></span>`).join("")}</div><span class="eyebrow">Question ${S.quiz.step + 1} of 9</span><h2>${q.title}</h2><p class="muted small">${q.help}</p><div class="quiz-choices ${q.choices.length > 4 ? "compact" : ""}">${q.choices.map((c) => `<button class="quiz-choice" data-quiz-answer="${esc(c.value)}" aria-pressed="${S.quiz.answers[q.key] === c.value}"><b>${esc(c.label)}</b>${c.help ? `<span>${esc(c.help)}</span>` : ""}</button>`).join("")}</div><div class="quiz-footer">${button("← Back", 'data-action="quiz-back"', "tertiary", S.quiz.step === 0 ? "disabled" : "")}<p class="small muted">${S.quiz.step + 1} / 9</p>${button(S.quiz.step === 8 ? "Find my three ideas" : "Continue →", 'data-action="quiz-next"', "primary", S.quiz.answers[q.key] ? "" : "disabled")}</div></section></div>`;
  }
  function recommendations() {
    const a = S.quiz.answers,
      isClothes = a.category === "clothing";
    let items = [];
    const len =
      a.scale === "A shorter, lighter make"
        ? 16
        : a.scale === "A longer, roomier make"
          ? 29
          : 23;
    if (isClothes && a.kind === "Tops")
      items = [
        {
          id: "boxy_top",
          name: "The everyday boxy top",
          options: { ease: 6 },
          detail: "Relaxed ease and a simple faced neckline.",
        },
        {
          id: "boxy_top",
          name: "The roomy weekend top",
          options: { ease: 9 },
          detail: "More room through the body, with the same cut-on sleeves.",
        },
        {
          id: "boxy_top",
          name: "The closer-fit woven top",
          options: { ease: 4 },
          detail: "A little less ease for a cleaner silhouette.",
        },
      ];
    else if (isClothes && a.kind === "Pants or shorts")
      items = [
        {
          id: "elastic_pants",
          name: "The relaxed lounge pant",
          options: { ease: 4, hem_circ: 20 },
          detail: "Elastic waist and a straight leg.",
        },
        {
          id: "elastic_pants",
          name: "The roomy lounge pant",
          options: { ease: 6, hem_circ: 24 },
          detail: "Extra hip ease and a wider leg opening.",
        },
        {
          id: "elastic_pants",
          name: "The easy woven short",
          options: { ease: 4, hem_circ: 26 },
          detail: "A shorter variation. Enter your intended side length.",
          measurements: { outseam: 20 },
        },
      ];
    else if (isClothes)
      items = [
        {
          id: "gathered_skirt",
          name: "The everyday gathered skirt",
          options: { fullness: 1.5, pockets: a.detail === "Pockets, please" },
          detail: "An easy elastic waist, with your choice of pockets.",
          measurements: { length: len },
        },
        {
          id: "circle_skirt",
          name: "The swishy half-circle",
          options: { fullness: "half" },
          detail: "A curved hem and a little everyday movement.",
          measurements: { length: len },
        },
        {
          id: "aline_skirt",
          name: "The gentle A-line",
          options: { flare: 1.5, lined: false },
          detail: "A shaped waist and zip closure for a neat finish.",
          measurements: { length: len },
        },
      ];
    else if (a.category === "accessories" || a.kind === "Everyday bags")
      items = [
        {
          id: "tote",
          name: "The little errand tote",
          options: { width: 12, height: 12, depth: 3, strap_len: 20 },
          detail: "A smaller boxed-bottom bag for the essentials.",
        },
        {
          id: "tote",
          name: "The everyday carryall",
          options: { width: 14, height: 15, depth: 4, strap_len: 24 },
          detail: "A versatile shoulder bag with useful depth.",
        },
        {
          id: "tote",
          name: "The generous market tote",
          options: { width: 17, height: 17, depth: 5, strap_len: 26 },
          detail: "Extra room for a market day or a few good books.",
        },
      ];
    else
      items = [
        {
          id: "envelope_pillow",
          name: "The small soft accent",
          options: { insert: 14 },
          detail: "A 14-inch envelope cover, made for a matching insert.",
        },
        {
          id: "envelope_pillow",
          name: "The everyday cushion",
          options: { insert: 18 },
          detail: "An 18-inch cover with a practical overlapping back.",
        },
        {
          id: "envelope_pillow",
          name: "The generous reading pillow",
          options: { insert: 22 },
          detail: "A 22-inch envelope cover for a comfortable corner.",
        },
      ];
    if (a.priority === "simple")
      items.sort((a, b) => (a.id === "aline_skirt") - (b.id === "aline_skirt"));
    return items;
  }
  function quizResults() {
    const a = S.quiz.answers,
      supported = [
        "Skirts",
        "Tops",
        "Pants or shorts",
        "Bags",
        "Pillows",
        "Everyday bags",
        "Pillow covers",
      ],
      unsupported = !supported.includes(a.kind);
    return `${heading("Your three starting points", "A few ideas, <em>just for you.</em>", "These are recommendations from the supported draft library. You’ll choose measurements before anything is printed.")}<p class="notice ${unsupported ? "warning" : ""}">${unsupported ? `${esc(a.kind)} do not yet have a printable draft here. These three ${a.category === "clothing" ? "garment" : a.category === "accessories" ? "tote" : "pillow"} alternatives use working patterns; they do not generate your original ${esc(a.kind).toLowerCase()} idea.` : "Each suggestion uses a working parametric draft. The illustration is an idea preview, not a cutting pattern."}</p><div class="recommendations">${recommendations()
      .map((r, i) => {
        const localOpts = {
          ...defaultOptions(project(r.id)),
          ...Object.fromEntries(
            Object.entries(r.options).map(([k, v]) => [
              k,
              project(r.id).options.find((o) => o.key === k)?.length
                ? displayed(v)
                : v,
            ]),
          ),
        };
        return `<article class="pattern-card glass"><div class="pattern-thumb">${art(r.id, localOpts)}</div><div class="pattern-card-body"><span class="badge">Supported draft · ${i + 1} of 3</span><h3>${r.name}</h3><p>${r.detail}</p>${button("Make this my starting point", 'data-recommendation="' + i + '"', "primary")}</div></article>`;
      })
      .join(
        "",
      )}</div><div class="actions">${button("← Refine my answers", 'data-action="quiz-refine"', "secondary")}${button("Start over", 'data-action="quiz-reset"', "tertiary")}</div><p class="bottom-note">Your quiz preferences become project notes. Only the visible supported options and entered measurements control the draft.</p>`;
  }
  function photoGuessPanel() {
    if (!S.photo) return "";
    if (S.photoClassifying) {
      return `<div class="notice" role="status"><span class="spinner"></span> Reading the silhouette locally…</div>`;
    }
    if (!S.photoGuesses || !S.photoGuesses.length) {
      return `<div class="notice">Local vision could not rank a shape yet. Pick the closest supported draft below.</div>`;
    }
    return `<div class="field"><span class="eyebrow">Local vision suggestion</span><p class="small muted" style="margin:6px 0 12px">${esc(S.photoVisionNote || "Confirm the closest supported shape before drafting.")}</p><div class="option-picks" role="list">${S.photoGuesses.map((g, i) => {
      const pct = Math.round(clamp01(g.score) * 100);
      return `<button type="button" class="option-pick" data-photo-guess="${esc(g.id)}" aria-pressed="${S.photoDraft === g.id}" role="listitem"><div class="mini-art">${art(g.id, null, true)}</div><span>${esc(g.name)}</span><span class="badge">${i === 0 ? "Top match · " : ""}${pct}%</span></button>`;
    }).join("")}</div></div>`;
  }
  function clamp01(n) {
    return Math.max(0, Math.min(1, Number(n) || 0));
  }
  function photo() {
    return `${heading("Bring a reference", "Keep what you <em>love.</em>", "Upload a garment photo. Local computer vision suggests the closest supported draft — your measurements still drive the fit.")}<div class="two-column"><section class="glass panel"><div class="reference-box" id="reference-drop">${S.photo ? `<img src="${esc(S.photo)}" alt="Your uploaded garment reference"><div class="reference-name">${esc(S.photoName)}</div><div class="actions">${button("Remove photo", 'data-action="remove-photo"', "secondary")}</div>` : `<span class="route-icon">${icon("photo")}</span><h3>A picture to begin with</h3><p>Garment laid flat or on a hanger works best.<br>PNG, JPEG or WebP, up to 8 MB.</p><label class="sr-only" for="photo-file">Choose a reference photo</label><input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp"><p class="small muted" style="margin:12px 0 0">Or drop an image here.</p>`}</div><p class="small muted" style="margin:16px 0 0">Your image stays in this tab. Classification runs in your browser only — nothing is uploaded to a vision API or LLM.</p></section><section class="glass panel"><h2>Match it to a draft</h2><div class="stack">${photoGuessPanel()}<div class="field"><label for="photo-preserve">What do you want to keep?</label><div class="keep-chips" role="group" aria-label="Reference details to preserve">${["Silhouette", "Neckline", "Sleeves", "Details"].map((name) => `<button type="button" class="keep-chip" data-photo-keep="${name}" aria-pressed="${S.photoKeep.includes(name)}">${name}</button>`).join("")}</div><textarea id="photo-preserve" maxlength="1000" placeholder="The easy shape, the full skirt, the useful pockets…">${esc(S.photoPreserve)}</textarea></div><div class="field"><label for="photo-change">What would you change?</label><textarea id="photo-change" maxlength="1000" placeholder="A little shorter, a roomier fit, a different fabric…">${esc(S.photoChange)}</textarea></div><div class="field"><label for="photo-draft">Closest supported shape</label><select id="photo-draft">${S.catalog.projects.map((p) => `<option value="${p.id}" ${p.id === S.photoDraft ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div><div class="notice">Vision only picks the garment <em>type</em> among the seven checked drafts. Body measurements you enter still create the fit. Photos cannot invent new constructions or copy exact styling.</div>${button("Continue with this starting point " + icon("arrow"), 'data-action="use-reference"', "primary")}</div></section></div>`;
  }
  function optionFields() {
    return project()
      .options.map((o) => {
        const val = opts()[o.key],
          id = "option-" + o.key;
        if (o.type === "boolean")
          return `<div class="field full"><label class="check"><input id="${id}" type="checkbox" data-option="${o.key}" ${val ? "checked" : ""}><span>${esc(o.label)}</span></label></div>`;
        if (o.type === "select")
          return `<div class="field"><label for="${id}">${esc(o.label)}</label><select id="${id}" data-option="${o.key}">${o.choices.map((c) => `<option value="${esc(c.value)}" ${String(val) === String(c.value) ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>`;
        return numberField(
          id,
          o.label,
          val,
          o.min,
          o.max,
          o.length ? S.units : "",
          `data-option="${o.key}"`,
          false,
          o.help || "",
          o.length,
        );
      })
      .join("");
  }
  function numberField(
    id,
    label,
    value,
    min,
    max,
    unit,
    attributes,
    required,
    help = "",
    convert = true,
  ) {
    const mn = convert && min !== undefined ? displayed(min) : min,
      mx = convert && max !== undefined ? displayed(max) : max;
    return `<div class="field"><label for="${id}">${esc(label)}${required ? ' <span class="required" aria-label="required">*</span>' : ""}</label><div class="input-unit"><input id="${id}" type="number" inputmode="decimal" step="any" ${mn !== undefined ? `min="${mn}"` : ""} ${mx !== undefined ? `max="${mx}"` : ""} value="${esc(value ?? "")}" ${required ? "required" : ""} ${attributes} aria-describedby="${id}-help"><span>${esc(unit)}</span></div><small id="${id}-help">${help ? esc(help) + " " : ""}${mn !== undefined && mx !== undefined ? `${mn}–${mx}${unit ? " " + unit : ""}.` : ""}</small></div>`;
  }
  function unitControl() {
    return `<div class="segmented" role="group" aria-label="Measurement units"><button type="button" data-unit="in" aria-pressed="${S.units === "in"}">in</button><button type="button" data-unit="cm" aria-pressed="${S.units === "cm"}">cm</button></div>`;
  }
  function builder() {
    return `${heading("Build it your way", "A shape. A detail.<br><em>Your kind of thing.</em>", "Start with a working pattern, then explore the details it can really draft.")}<div class="two-column"><div class="stack"><section class="glass panel"><div class="panel-heading"><span class="step-number">1</span><h2>Find your shape</h2></div><p class="small muted">Tap a shape, or drag it onto the sketch above.</p><div class="option-picks">${S.catalog.projects.map((p) => `<button class="option-pick" draggable="true" data-builder-project="${p.id}" aria-pressed="${S.project === p.id}"><div class="mini-art">${art(p.id, null, true)}</div>${esc(p.name)}</button>`).join("")}</div></section><section class="glass panel"><div class="field-top"><div class="panel-heading"><span class="step-number">2</span><h2>Play with the details</h2></div>${unitControl()}</div><div class="form-grid">${optionFields()}</div>${colorPicker()}<p class="small muted" style="margin:18px 0 0">Changes update the concept illustration. Exact cutting geometry is calculated when you generate the PDF.</p></section><details class="glass panel small muted"><summary>What about necklines, sleeves, bows and other details?</summary><p style="margin:14px 0 0">This version includes only the options shown for each draft. The boxy top has a fixed faced neckline and cut-on sleeves. New necklines, set-in sleeves, collars, bows and mixed-garment combinations need a new checked draft; they cannot be attached as printable components here.</p></details></div><aside class="glass preview-panel builder-preview"><div class="workspace-art builder-canvas" id="builder-art">${art()}</div><div class="preview-body"><span class="eyebrow">Your starting shape</span><h3>${esc(project().name)}</h3><p>${esc(project().description)}</p><span class="badge">Concept illustration · not to scale</span><div class="actions">${button("Reset this shape", 'data-action="reset-builder"', "tertiary")}${button("Add my measurements " + icon("arrow"), 'data-route="workspace"', "primary full-width")}</div></div><div class="preview-foot">Seven supported drafts, with real seam and print checks. A test make is still the best way to learn how yours fits.</div></aside></div>`;
  }
  function request() {
    const p = project(),
      m = {};
    p.measurements.forEach((f) => {
      const v = S.measurements[f.key];
      if (v !== "" && v !== null && v !== undefined) m[f.key] = Number(v);
    });
    const options = {};
    p.options.forEach((o) => {
      const v = opts()[o.key];
      options[o.key] = o.type === "number" ? (v === "" ? NaN : Number(v)) : v;
    });
    return {
      project: S.project,
      level: S.level,
      units: S.units,
      paper: S.paper,
      fabric_width: Number(S.fabric_width),
      name: S.name.trim() || p.name,
      measurements: m,
      options,
    };
  }
  function validateRequest(r, requireAll = true) {
    const errors = [],
      p = IDS.includes(r.project) ? project(r.project) : null;
    if (!p) return ["Unknown pattern."];
    if (!["in", "cm"].includes(r.units))
      errors.push("Choose inches or centimetres.");
    if (!["a4", "letter"].includes(r.paper))
      errors.push("Choose A4 or US Letter.");
    if (!Number.isInteger(r.level) || r.level < 1 || r.level > 10)
      errors.push("Instruction level must be 1–10.");
    if (!validTitle(r.name))
      errors.push(
        "Use a project title of 1–80 basic letters, numbers, spaces, or . , ' ( ) - .",
      );
    if (
      !Number.isFinite(r.fabric_width) ||
      r.fabric_width < S.catalog.fabric_width.min ||
      r.fabric_width > S.catalog.fabric_width.max
    )
      errors.push(
        `Fabric width must be ${S.catalog.fabric_width.min}–${S.catalog.fabric_width.max} inches.`,
      );
    if (
      !r.measurements ||
      typeof r.measurements !== "object" ||
      Array.isArray(r.measurements)
    )
      return [...errors, "Measurements must be an object."];
    if (!r.options || typeof r.options !== "object" || Array.isArray(r.options))
      return [...errors, "Options must be an object."];
    const convert = (n) => (r.units === "cm" ? n / 2.54 : n);
    Object.keys(r.measurements).forEach((k) => {
      if (!p.measurements.some((f) => f.key === k))
        errors.push("Unexpected measurement: " + k);
    });
    p.measurements.forEach((f) => {
      const v = r.measurements[f.key];
      if (v === undefined) {
        if (requireAll && f.required)
          errors.push("Enter " + f.label.toLowerCase() + ".");
        return;
      }
      if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        convert(v) < f.min - 0.0001 ||
        convert(v) > f.max + 0.0001
      )
        errors.push(
          `${f.label} must be ${r.units === "cm" ? round(f.min * 2.54) : f.min}–${r.units === "cm" ? round(f.max * 2.54) : f.max} ${r.units}.`,
        );
    });
    Object.keys(r.options).forEach((k) => {
      if (!p.options.some((o) => o.key === k))
        errors.push("Unexpected option: " + k);
    });
    p.options.forEach((o) => {
      const v = r.options[o.key];
      if (v === undefined) return;
      if (o.type === "boolean" && typeof v !== "boolean")
        errors.push("Invalid " + o.label + ".");
      else if (o.type === "select" && !o.choices.some((c) => c.value === v))
        errors.push("Invalid " + o.label + ".");
      else if (o.type === "number") {
        const n = o.length ? convert(v) : v;
        if (
          typeof v !== "number" ||
          !Number.isFinite(v) ||
          n < o.min - 0.0001 ||
          n > o.max + 0.0001
        )
          errors.push(
            `${o.label} must be ${o.length && r.units === "cm" ? round(o.min * 2.54) : o.min}–${o.length && r.units === "cm" ? round(o.max * 2.54) : o.max}${o.length ? " " + r.units : ""}.`,
          );
      }
    });
    return errors;
  }
  function rectanglesOnly() {
    return (
      S.project === "envelope_pillow" ||
      (S.project === "gathered_skirt" && !opts().pockets)
    );
  }
  function preview() {
    return `<aside><section class="glass preview-panel"><div class="workspace-art" id="workspace-art">${art()}</div><div class="preview-body"><span class="eyebrow">Your pattern, taking shape</span><h3>${esc(project().name)}</h3><p id="preview-note">${S.sample ? "Sample measurements · not a personal fit" : "Your measurements, your pace"}</p><dl class="spec-list"><dt>Paper</dt><dd id="preview-paper">${S.paper === "a4" ? "A4" : "US Letter"}</dd><dt>Instructions</dt><dd id="preview-level">Level ${S.level} of 10</dd><dt>Output</dt><dd id="preview-output">${rectanglesOnly() ? "Cutting list + guide" : "Tiled PDF + guide"}</dd></dl>${button("Save to my studio", 'data-action="save"', "secondary")}</div><div class="preview-foot">Illustration only; not a cutting template. The generated PDF contains the calculated pieces or rectangular cutting list.</div></section></aside>`;
  }
  function generationResult() {
    if (S.generation)
      return `<div class="generation-progress" role="status"><span class="spinner"></span> Drafting and checking your pattern…<p>Calculating seams, planning fabric, and verifying the printed dimensions. This can take up to two minutes.</p></div>`;
    if (S.error)
      return `<div class="notice error generation-result" role="alert">${esc(S.error)}</div>`;
    if (S.result)
      return `<div class="notice success generation-result" role="status"><b>Your PDF passed the engine checks.</b><br>${esc(S.result.name)}${S.result.sample ? " · SAMPLE MEASUREMENTS" : ""}<div class="actions"><a class="button primary" href="${S.result.url}" download="${esc(S.result.filename)}">${icon("download")} Download PDF</a><a class="button secondary" href="${S.result.url}" target="_blank" rel="noopener">Open PDF & print ↗</a></div><p style="margin-top:14px">${S.result.rectangles ? "This design uses rectangular cutting dimensions, so it has no tiled pattern or scale-check page. Follow its cutting list." : "Print the PDF’s check page first at 100% / Actual size. Measure the test square before printing the remaining tiles. Turn off “Fit to page”."}<br>Geometry checks are not a sewn-fit test. Make a test version before using special fabric.</p></div>`;
    return "";
  }
  function workspaceDesign() {
    const p = project();
    return `${heading("Your pattern workspace", "Let’s make it <em>yours.</em>", "Choose your measurements and instruction detail. We’ll calculate the draft, plan the fabric and verify the PDF before you download it.")}<div class="workspace-grid"><form id="pattern-form" class="stack" novalidate><section class="glass panel"><div class="panel-heading"><span class="step-number">1</span><h2>The starting point</h2></div><div class="form-grid"><div class="field full"><label for="workspace-project">Supported pattern</label><select id="workspace-project">${S.catalog.projects.map((x) => `<option value="${x.id}" ${x.id === S.project ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div><div class="field full"><label for="workspace-name">Project name <span class="muted">(optional)</span></label><input type="text" id="workspace-name" maxlength="80" value="${esc(S.name)}" placeholder="${esc(p.name)}" autocomplete="off"></div>${optionFields()}</div>${colorPicker()}</section><section class="glass panel"><div class="field-top"><div><div class="panel-heading"><span class="step-number">2</span><h2>${p.measurements.length ? "Your measurements" : "Your project dimensions"}</h2></div></div>${unitControl()}</div>${p.measurements.length ? `<p class="small muted">Measure your body, not a clothing size. The draft adds its own wearing ease. Required fields are marked *.</p><div class="form-grid">${p.measurements.map((f) => numberField("measure-" + f.key, f.label, S.measurements[f.key], f.min, f.max, S.units, `data-measure="${f.key}"`, f.required, f.help)).join("")}</div><div class="divider"></div><label class="check"><input type="checkbox" id="sample-toggle" ${S.sample ? "checked" : ""}><span><b>Try clearly labelled sample measurements</b>For exploring the output. These are not your personal measurements. Turning this off clears the sample values.</span></label>${S.sample ? '<p class="notice warning" style="margin-top:14px">Sample mode is on. The PDF title will identify this as a sample, even if you adjust the numbers.</p>' : ""}` : `<p class="small muted">No body measurements are needed for this design. Set the dimensions in the options above; all dimensional options use ${S.units === "cm" ? "centimetres" : "inches"}.</p>`}</section><section class="glass panel"><div class="panel-heading"><span class="step-number">3</span><h2>At your own pace</h2></div><p class="small muted">Five starting points for instruction detail. Pattern geometry stays the same at every level.</p><div class="skill-grid" role="group" aria-label="Sewing experience">${PERSONAS.map((x) => `<button type="button" class="skill-choice" data-level="${x.value}" aria-pressed="${S.level === x.value}"><span aria-hidden="true">${x.icon}</span>${x.name}</button>`).join("")}</div><p class="small muted" id="level-description">${esc(PERSONAS.find((x) => x.value === S.level)?.text || "A custom instruction level, using the original engine’s ten-level scale.")}</p><details class="small muted"><summary>Fine-tune the instruction level (1–10)</summary><div class="field" style="margin-top:12px"><label for="exact-level">Exact instruction level</label><select id="exact-level">${S.catalog.levels.map((l) => `<option value="${l.value}" ${l.value === S.level ? "selected" : ""}>${l.value} — ${esc(l.label)}</option>`).join("")}</select></div></details>${instructionStyle()}</section><section class="glass panel"><div class="panel-heading"><span class="step-number">4</span><h2>Fabric, paper & notes</h2></div><div class="form-grid"><div class="field"><label for="paper">Print-at-home paper</label><select id="paper"><option value="letter" ${S.paper === "letter" ? "selected" : ""}>US Letter</option><option value="a4" ${S.paper === "a4" ? "selected" : ""}>A4</option></select><small>Same true-scale pieces, a different paper size.</small></div>${numberField("fabric-width", "Usable fabric width", S.fabric_width, S.catalog.fabric_width.min, S.catalog.fabric_width.max, "in", "data-fabric-width", true, "Always entered in inches, including in cm mode.", false)}<div class="field full"><label for="project-notes">Notes for your future self</label><textarea id="project-notes" maxlength="4000" placeholder="Fabric ideas, reference details, fitting notes…">${esc(S.notes)}</textarea><small>Notes stay in your tab unless you save a studio project. They are not sent for previews or PDF generation and do not change the pattern.</small></div></div><div class="notice" style="margin-top:18px">${esc(p.warnings?.join(" ") || "Use a suitable woven fabric and make a test version first. The PDF includes materials, construction steps and a calculated cutting plan.")}</div></section><section class="glass panel"><div class="panel-heading"><span class="step-number">5</span><h2>Ready for the making</h2></div><p class="small muted">Only entered measurements, the title, and supported pattern settings are sent to this app’s server. Photos and project notes stay in the browser.</p><div class="notice">These drafts pass computational checks. They have not been physically sewn or fit-tested. Sew a test version first, and verify your printer’s scale before cutting.</div><div class="actions"><button class="button primary" id="generate-button" type="submit" ${S.generation ? "disabled" : ""}>${icon("download")} ${S.generation ? "Checking your pattern…" : "Generate my checked PDF"}</button>${button("Save project", 'data-action="save"', "secondary")}</div><div id="generation-result">${generationResult()}</div><p class="status-line" id="print-output-description">${rectanglesOnly() ? "This design produces a rectangular cutting list and instruction booklet." : "Includes tiled pieces, a scale-check page, instructions and cutting plan."} SVG and large-format PDF export are not included in this version.</p></section></form>${preview()}</div>`;
  }

  function workspaceTabs() {
    return `<div class="segment" role="tablist" aria-label="Pattern workspace tabs">${[
      ["design", "The design"],
      ["pieces", "Pattern pieces"],
      ["instructions", "Instructions"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" role="tab" id="tab-${id}" data-workspace-tab="${id}" aria-controls="panel-${id}" aria-selected="${S.workspaceTab === id}" tabindex="${S.workspaceTab === id ? 0 : -1}">${label}</button>`,
      )
      .join("")}</div>`;
  }
  function instructionStyle() {
    const wording =
      S.level <= 2
        ? "Find the long arrow on your pattern piece. This is the grainline. Place the piece on your fabric so this arrow runs parallel to the finished woven edge (the selvage). Measure from both ends of the arrow to the selvage; the distances should match."
        : S.level <= 4
          ? "Place the grainline arrow parallel to the selvage (the finished woven edge). Check the distance from each end of the arrow to the selvage before pinning."
          : S.level <= 6
            ? "Align the grainline parallel to the selvage; measure at both arrow ends, then pin."
            : S.level <= 8
              ? "Lay out on grain. Check grainline-to-selvage distances before cutting."
              : "Lay out on grain; verify parallel grainline/selvage alignment.";
    return `<div class="instruction-style"><div class="between"><span class="eyebrow">Your instruction style</span><span class="badge">Level ${S.level}</span></div><h3>Find your grainline.</h3><p>${wording}</p><div class="symbol-key"><span>↕ Grainline: parallel to selvage</span>${S.level <= 5 ? "<span>⋮ Fold: place on folded edge</span><span>∨ Notch: match seam points</span>" : ""}</div><p class="small muted" style="margin:12px 0 0">General technique example. Generate the draft preview below for your actual project’s construction steps.</p></div>`;
  }
  function safePieceSVG(piece) {
    const isPoints = (points) =>
      Array.isArray(points) &&
      points.length >= 2 &&
      points.length <= 10000 &&
      points.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every(
            (n) =>
              typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1000,
          ),
      );
    if (!isPoints(piece.cutline))
      return '<p class="small muted">A piece preview is unavailable. Use the checked PDF after generation.</p>';
    const xs = piece.cutline.map((p) => p[0]),
      ys = piece.cutline.map((p) => p[1]);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      bottom = Math.min(...ys),
      top = Math.max(...ys);
    const width = right - left,
      height = top - bottom;
    if (width <= 0 || height <= 0) return "";
    const pad = Math.max(width, height) * 0.05;
    const path = (points) =>
      points.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ") + " Z";
    const seam = isPoints(piece.seamline)
      ? `<path d="${path(piece.seamline)}" fill="none" stroke="#76516b" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`
      : "";
    const grain = isPoints(piece.grain)
      ? `<polyline points="${piece.grain.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#a47b92" stroke-width="1" vector-effect="non-scaling-stroke"/>`
      : "";
    return `<svg viewBox="${left - pad} ${bottom - pad} ${width + pad * 2} ${height + pad * 2}" role="img" aria-label="Calculated outline for ${esc(piece.name)}; screen preview is not print scale"><g transform="translate(0 ${bottom + top}) scale(1 -1)"><path d="${path(piece.cutline)}" fill="#f2e3eb" stroke="#76516b" stroke-width="1.4" vector-effect="non-scaling-stroke"/>${seam}${grain}</g></svg>`;
  }
  function previewStatus() {
    if (S.previewLoading)
      return '<div class="generation-progress" role="status"><span class="spinner"></span> Calculating your draft and instructions…</div>';
    if (S.previewError)
      return `<div class="notice error" role="alert">${esc(S.previewError)}</div>`;
    return "";
  }
  function previewControls() {
    return `<div class="preview-controls">${button(S.previewLoading ? "Calculating your draft…" : S.preview ? "Refresh calculated preview" : "Preview my pattern", 'data-action="preview-pattern"', "primary full-width", S.previewLoading ? "disabled" : "")}${button("Edit measurements & options", 'data-workspace-tab="design"', "tertiary full-width")}</div>${previewStatus()}`;
  }
  function actualPieces() {
    if (!S.preview)
      return `<section class="glass preview-empty"><span class="eyebrow">The shape behind your idea</span><h2>Real pieces.<br>Ready for a <em>closer look.</em></h2><p>Enter your measurements in The design, then calculate the actual pattern outlines and rectangular cutting list. These are derived from the same draft as the PDF.</p>${previewControls()}<p class="small muted" style="margin:17px 0 0">Screen previews are not print-scale templates. PDF scale verification happens when you generate the downloadable file.</p></section>`;
    const p = S.preview;
    return `<section class="glass panel"><span class="eyebrow">Calculated from your settings</span><h2>${esc(p.title)}</h2><div class="notice">${esc(p.notice || "Geometry preview only. Generate the checked PDF for printing; the screen is not a cutting template.")}</div><p class="small muted" style="margin:13px 0">Draft dimensions below are in inches. Centimetre inputs have been converted by the engine.</p>${p.pieces.map((piece, i) => `<article class="actual-piece"><div class="between"><h3>${esc(piece.name)}</h3><span class="badge">Piece ${String.fromCharCode(65 + i)}</span></div>${safePieceSVG(piece)}<p class="small"><strong>${esc(piece.cut)}</strong> · solid: cut edge · dashed: seam line</p>${piece.notes.length ? `<p class="small muted">${piece.notes.map(esc).join(" · ")}</p>` : ""}<p class="small muted">Schematic outline only; notches, fold-edge types and internal dart marks are not shown here. The generated PDF carries the complete markings and print scale.</p></article>`).join("")}${p.rectangles.length ? `<h3 style="margin:22px 0 12px">Measure-and-cut rectangles</h3>${p.rectangles.map((rect, i) => `<div class="piece-row"><span class="piece-letter">${i + 1}</span><span><strong>${esc(rect.name)}</strong><small>Cut ${esc(rect.count)} · ${round(rect.width)} × ${round(rect.height)} in</small></span></div>`).join("")}` : ""}${!p.pieces.length ? '<p class="notice" style="margin-top:16px">This project is made from measured rectangles. Its PDF contains a cutting plan and instructions, without tiled pattern pieces or a scale-check page.</p>' : ""}<div class="divider"></div><h3>Your fabric plan</h3><p class="small muted">${esc(p.fabric.yards)} yards of ${esc(p.fabric.width)}-inch main fabric · ${esc(p.fabric.mode)}. Allow extra for shrinkage and print matching; lining and interfacing are separate.</p><details class="small muted"><summary>View computational draft checks</summary>${p.checks.map((c) => `<p style="margin:10px 0"><b>${c.passed ? "✓" : "!"} ${esc(c.name)}</b><br>${esc(c.result)}</p>`).join("")}</details>${p.warnings.length ? `<div class="notice warning" style="margin-top:16px">${p.warnings.map(esc).join("<br>")}</div>` : ""}<div class="actions">${button("Refresh preview", 'data-action="preview-pattern"', "secondary", S.previewLoading ? "disabled" : "")}${button("Edit the design", 'data-workspace-tab="design"', "tertiary")}</div>${previewStatus()}</section>${workspacePrintPanel()}`;
  }
  function actualInstructions() {
    const skillChoices = `<div class="skill-grid" role="group" aria-label="Sewing experience">${PERSONAS.map((x, i) => `<button type="button" class="skill-choice" data-level="${x.value}" aria-pressed="${S.level === x.value}"><span>${i + 1}</span>${x.name}</button>`).join("")}</div>`;
    const intro = `<section class="glass panel"><span class="eyebrow">Same design. Your pace.</span><h2>Make it make <em>sense.</em></h2>${skillChoices}<p class="small muted">Choose the amount of explanation that works for you. Changing the level refreshes instruction detail, never the draft’s geometry.</p>${instructionStyle()}</section>`;
    if (!S.preview)
      return `${intro}<section class="glass panel" style="margin-top:18px"><h3>Your project’s actual instructions</h3><p class="small muted">Add the required measurements in The design, then calculate a preview to read the engine’s materials, preparation and construction steps.</p>${previewControls()}</section>`;
    const p = S.preview,
      i = p.instructions;
    const list = (title, values) =>
      values.length
        ? `<h3>${title}</h3><ul>${values.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`
        : "";
    return `${intro}<section class="glass panel actual-instructions"><span class="eyebrow">${esc(p.title)} · engine level ${esc(p.level)}</span><h2>Your making plan.</h2><p>${esc(i.description)}</p><p class="small muted">These engine instructions use inches. Centimetre measurements were converted when drafting.</p>${p.warnings.length ? `<div class="notice warning">${p.warnings.map(esc).join("<br>")}</div>` : ""}<div class="notice">These are the engine’s actual instructions for your draft. They have not been followed in a physical sewing trial. Check the generated PDF’s pattern and print scale before cutting.</div>${list("Gather your materials", i.materials)}${list("Before you begin", i.before)}${i.steps.map((step, index) => `<article class="instruction-step"><span class="eyebrow">Step ${index + 1}</span><h3>${esc(step.title)}</h3><p>${esc(step.text)}</p>${step.tip ? `<p class="notice">${esc(step.tip)}</p>` : ""}${step.check ? `<p class="notice">Check: ${esc(step.check)}</p>` : ""}</article>`).join("")}${i.glossary.length ? `<h3>A little sewing vocabulary</h3>${i.glossary.map(([term, description]) => `<p><b>${esc(term)}</b><br>${esc(description)}</p>`).join("")}` : ""}<div class="actions">${button("Refresh instructions", 'data-action="preview-pattern"', "secondary", S.previewLoading ? "disabled" : "")}</div>${previewStatus()}</section>${workspacePrintPanel()}`;
  }
  function workspacePrintPanel() {
    return `<section class="glass panel" style="margin-top:18px"><span class="eyebrow">Made to leave the screen</span><h2>From preview to <em>paper.</em></h2><p class="small muted">${S.paper === "a4" ? "A4" : "US Letter"} · ${rectanglesOnly() ? "Rectangular cutting plan" : "Print-at-home tiled PDF"}. The downloadable PDF is checked separately for its applicable dimensions and print scale.</p><div class="actions"><button type="button" class="button primary full-width" id="generate-button" data-action="generate-pdf" ${S.generation ? "disabled" : ""}>${icon("download")} ${S.generation ? "Checking your pattern…" : "Generate my checked PDF"}</button>${button("Save to my studio", 'data-action="save"', "secondary full-width")}</div><div id="generation-result">${generationResult()}</div></section>`;
  }
  function workspace() {
    if (S.workspaceTab === "design") {
      const content = workspaceDesign(),
        at = content.indexOf('<div class="workspace-grid">');
      return (
        content.slice(0, at) +
        workspaceTabs() +
        `<div id="panel-design" role="tabpanel" aria-labelledby="tab-design">` +
        content.slice(at) +
        `</div>`
      );
    }
    return `${heading("Your pattern workspace", `${esc(S.name || project().name)}<br><em>Made by you.</em>`, "Real draft details, with clear room for a test make.")}${workspaceTabs()}<div id="panel-${S.workspaceTab}" role="tabpanel" aria-labelledby="tab-${S.workspaceTab}">${S.workspaceTab === "pieces" ? actualPieces() : actualInstructions()}</div>`;
  }
  function validPreview(data, req) {
    const text = (value) => typeof value === "string" && value.length <= 20000;
    const strings = (value) =>
      Array.isArray(value) && value.length <= 200 && value.every(text);
    const positive = (value) =>
      typeof value === "number" && Number.isFinite(value) && value > 0;
    const finite = (value) =>
      typeof value === "number" && Number.isFinite(value);
    if (
      !data ||
      typeof data !== "object" ||
      data.validation !== "geometry-preview" ||
      data.project !== req.project ||
      data.level !== req.level ||
      data.units !== "in" ||
      !text(data.title) ||
      !text(data.notice)
    )
      return false;
    if (
      !Array.isArray(data.pieces) ||
      data.pieces.length > 50 ||
      !data.pieces.every(
        (p) =>
          p &&
          text(p.name) &&
          text(p.cut) &&
          positive(p.count) &&
          strings(p.notes) &&
          Array.isArray(p.cutline),
      )
    )
      return false;
    if (
      !Array.isArray(data.rectangles) ||
      data.rectangles.length > 100 ||
      !data.rectangles.every(
        (r) =>
          r &&
          text(r.name) &&
          positive(r.width) &&
          positive(r.height) &&
          positive(r.count),
      )
    )
      return false;
    if (
      !data.fabric ||
      !positive(data.fabric.width) ||
      !finite(data.fabric.yards) ||
      data.fabric.yards < 0 ||
      !text(data.fabric.mode)
    )
      return false;
    if (
      !strings(data.warnings) ||
      !Array.isArray(data.checks) ||
      data.checks.length > 500 ||
      !data.checks.every(
        (c) =>
          c && text(c.name) && text(c.result) && typeof c.passed === "boolean",
      )
    )
      return false;
    const i = data.instructions;
    return (
      !!i &&
      text(i.description) &&
      strings(i.materials) &&
      strings(i.before) &&
      Array.isArray(i.steps) &&
      i.steps.length <= 200 &&
      i.steps.every(
        (step) =>
          step &&
          text(step.title) &&
          text(step.text) &&
          (step.tip === undefined || text(step.tip)) &&
          (step.check === undefined || text(step.check)),
      ) &&
      Array.isArray(i.glossary) &&
      i.glossary.length <= 200 &&
      i.glossary.every(
        (row) => Array.isArray(row) && row.length === 2 && row.every(text),
      )
    );
  }
  async function previewPattern() {
    if (S.previewLoading) return;
    const req = request();
    if (S.sample) req.name = ("SAMPLE - " + req.name).slice(0, 80);
    const errors = validateRequest(req);
    if (errors.length) {
      S.previewError = errors.join("\n");
      render(false);
      return;
    }
    const revision = S.revision;
    S.previewLoading = true;
    S.previewError = "";
    render(false);
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 115000);
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(
          typeof data.detail === "string"
            ? data.detail
            : "The draft preview could not be calculated.",
        );
      if (!validPreview(data, req))
        throw Error(
          "The server returned an unexpected preview. No pattern was displayed.",
        );
      if (S.revision === revision) S.preview = data;
    } catch (e) {
      if (S.revision === revision)
        S.previewError =
          e.name === "AbortError"
            ? "The preview took too long and was stopped. Please try again."
            : e.message;
    } finally {
      clearTimeout(timer);
      S.previewLoading = false;
      if (S.route === "workspace") render(false);
    }
  }

  function chat() {
    if (!S.chat.length)
      S.chat = [
        {
          role: "guide",
          text: "Hello, maker. I can help you choose one of the seven supported patterns, explain a sewing term, or find your way through measurements and printing.\n\nI’m an offline, rule-based guide—not an AI designer. Tell me what you’d like to make.",
        },
      ];
    return `${heading("Talk it through", "A little guidance.<br><em>A little confidence.</em>", "Practical help from a small, offline sewing guide. No messages leave this tab.")}<section class="chat-panel glass"><span class="badge">Offline guide · rule-based replies</span><div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-label="Conversation with the offline sewing guide">${S.chat.map((m) => `<div class="chat-message ${m.role === "user" ? "user" : ""}"><span class="chat-meta">${m.role === "user" ? "You" : "Sewing guide"}</span>${esc(m.text)}${m.project ? `<div class="actions">${button("Open " + esc(project(m.project).name), 'data-chat-project="' + m.project + '"', "secondary")}</div>` : ""}</div>`).join("")}</div><div class="chat-suggestions">${["I’m new to sewing", "Help me choose a skirt", "How do I measure?", "How do I print?"].map((t) => `<button class="chip" data-chat-prompt="${esc(t)}">${esc(t)}</button>`).join("")}</div><form id="chat-form" class="chat-form"><label class="sr-only" for="chat-message">Your message to the sewing guide</label><textarea id="chat-message" class="chat-input" maxlength="1000" rows="2" required placeholder="What are you thinking of making?"></textarea><button class="button primary" type="submit" aria-label="Send message">${icon("send")}</button></form><p class="small muted" style="margin:14px 0 0">This guide explains and suggests. It does not interpret images, invent patterns, or modify geometry through conversation.</p></section>`;
  }
  function guideReply(text) {
    const t = text.toLowerCase();
    if (/\b(print|pdf|paper|tile|scale)\b/.test(t))
      return {
        text: "Generate the PDF in your Pattern workspace. For designs with pattern pieces, print its check page first at 100% or Actual size, never Fit to page. Measure the square with a real ruler before printing the tiles. Match the page-map rows and columns, then tape the tiles.\n\nPillow covers and gathered skirts without pockets use rectangular cutting lists instead of tiled pieces. Read their listed dimensions. A4 and US Letter are supported; SVG and large-format output are not.",
      };
    if (/\b(measur|measurement|waist|hip|bust|rise|centimet)/.test(t))
      return {
        text: "Tie a ribbon around your natural waist. Keep the tape level and snug without pulling it tight. Measure hips at the fullest part, and bust at its fullest point with arms relaxed. For pants rise, sit on a firm chair and measure from your waist down to the seat.\n\nChoose a draft in the Pattern workspace for the exact required measurements and help beside every field. Do not add ease yourself; the draft does that. Switch between inches and cm to convert entered dimensions.",
      };
    if (/\b(ease)\b/.test(t))
      return {
        text: "Ease is the extra room beyond your body measurement that lets you move and gives a garment its shape. Enter your actual body measurement; the supported draft adds ease. The top and pants let you change that amount. More ease gives a roomier shape, but cannot guarantee fit without a test garment.",
      };
    if (/seam allowance|grainline|notch|right sides|understitch/.test(t))
      return {
        text: "Seam allowance is the distance between the sewing line and cut edge; follow the allowance marked in the PDF. A grainline arrow runs parallel to the fabric’s selvage. Notches help you match pieces. “Right sides together” means the sides you want visible face each other. Understitching holds a facing inside by stitching it to the seam allowance.\n\nStart at instruction level 1 or 3 if you’d like more explanations in your booklet.",
      };
    if (/\b(fabric|linen|cotton|knit|stretch|jersey)\b/.test(t))
      return {
        text: "These drafts are for woven fabric. Stable cotton is a useful first choice; canvas suits totes, and lightweight cotton or linen blends suit relaxed garments. Knit/stretch patterns are not supported.\n\nPrewash as appropriate for the fabric, check its usable width, and read the generated materials and cutting plan before cutting. The plan is an estimate and does not account for print matching, shrinkage or one-way designs.",
      };
    if (
      /\b(dress|jacket|collar|sleeve|hat|quilt|stuffed|plush|baby|pouch|scrunch|curtain|basket)\b/.test(
        t,
      )
    )
      return {
        text: "That idea needs features or a pattern type beyond the seven available drafts. I can’t generate a checked custom pattern for it.\n\nThe supported starting points are three skirt shapes, pull-on pants or shorts, a boxy woven top with cut-on sleeves, a tote, and an envelope pillow cover. You can save inspiration notes, but they do not change the cutting geometry.",
      };
    if (/\b(pillow|cushion|home|decor)\b/.test(t))
      return {
        text: "An envelope pillow cover is a gentle home project. It uses one front and two overlapping back rectangles, without a zip. Measure your square pillow insert and set that size in the builder. Your PDF gives a cutting list and sewing instructions rather than tiled pattern pages.",
        project: "envelope_pillow",
      };
    if (/\b(bag|tote|market)\b/.test(t))
      return {
        text: "The tote has a boxed bottom and two straps. You can set its width, height, depth and strap length in the builder. Choose a stable woven fabric and check the finished dimensions suit what you’ll carry. The PDF includes a bag-body pattern and a strap cutting list.",
        project: "tote",
      };
    if (/\b(pant|pants|shorts|pajama|pyjama|trouser)\b/.test(t))
      return {
        text: "Pull-on pants or shorts use an elastic waist and a woven-fabric draft. You’ll need waist, hip, seated rise and desired side length. Crotch length is optional but helpful. The engine checks seam relationships; crotch fit remains personal, so make a test pair before using your favourite fabric.",
        project: "elastic_pants",
      };
    if (/\b(top|blouse|shirt)\b/.test(t))
      return {
        text: "The boxy top is a relaxed woven shape with cut-on sleeves and a faced neckline. Enter bust, hip and top length; head and upper-arm measurements can refine the checks. Change ease to make it closer or roomier. Neckline and sleeve style are fixed in this draft.",
        project: "boxy_top",
      };
    if (/\b(skirt|pocket|circle|aline|a-line)\b/.test(t)) {
      const id = /circle/.test(t)
        ? "circle_skirt"
        : /a-line|aline|zip|shaped/.test(t)
          ? "aline_skirt"
          : "gathered_skirt";
      return {
        text: "Three skirts, three different starting points: a gathered skirt with an elastic waist and optional pockets; a full- or half-circle skirt for movement; and a darted A-line skirt with a zip and optional lining.\n\nThe gathered skirt is a good place to explore a simple pull-on shape. Waist, hip and desired length are required. You can compare the alternatives in the builder.",
        project: id,
      };
    }
    if (/\b(beginner|new|first|easy|simple|start)\b/.test(t))
      return {
        text: "Start with an envelope pillow cover or a tote in stable woven cotton. Use instruction level 1 for the most detail. Keep your first fabric inexpensive and treat the make as a chance to learn.\n\nFor a first garment, consider the gathered skirt without pockets. Your PDF will include a cutting list and an elastic-waist construction guide.",
        project: "envelope_pillow",
      };
    if (/\b(save|studio|private|privacy|photo|upload|data)\b/.test(t))
      return {
        text: "Save projects explicitly to My studio to keep their settings, notes and entered measurements in this browser’s local storage. Export a JSON backup to move them. Photos and this conversation remain in the current tab and are never uploaded or exported.\n\nPreviewing a draft or generating a PDF sends only the title, measurements and supported settings to the app server. The server deletes its temporary generation files after the response. Browser storage is not an account or cloud backup.",
      };
    return {
      text: "I can offer guidance on the seven supported patterns, measuring, fabric, sewing terms, printing and saving. Try “I want a tote”, “Help me choose a skirt”, or “How do I print?”\n\nI can’t infer a new pattern from unrestricted text. For a design idea, choose a supported starting shape and keep extra ideas in your project notes.",
    };
  }
  function sendChat(text) {
    text = text.trim().slice(0, 1000);
    if (!text) return;
    S.chat.push({ role: "user", text }, { role: "guide", ...guideReply(text) });
    if (S.chat.length > 60) S.chat = S.chat.slice(-60);
    render(false);
    const log = $("#chat-log");
    log.scrollTop = log.scrollHeight;
    $("#chat-message")?.focus();
  }
  function studio() {
    return `${heading("My studio", "Good ideas deserve<br><em>a little home.</em>", "Your saved pattern settings, measurements and making notes, kept in this browser.")}<div class="studio-toolbar">${button(S.currentStudioId ? "Update current project" : "Save current project", 'data-action="save"', "primary")}${S.currentStudioId ? button("Save a copy", 'data-action="save-copy"', "secondary") : ""}${button("Export backup", 'data-action="export-studio"', "secondary", S.studio.length ? "" : "disabled")}${button("Import backup", 'data-action="import-studio"', "secondary")}${button("Paste backup JSON", 'data-action="paste-studio"', "secondary")}<input type="file" id="studio-import" accept="application/json,.json" hidden></div>${S.storageError ? `<p class="notice warning">${esc(S.storageError)}</p>` : ""}${
      S.studio.length
        ? `<div class="studio-grid">${[...S.studio]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map((item) => {
              const p = project(item.request.project);
              const artOpts = { ...item.request.options };
              p.options.forEach((o) => {
                if (o.length && item.request.units === "cm")
                  artOpts[o.key] /= 2.54;
              });
              return `<article class="studio-card glass"><div class="pattern-thumb">${tintArt(window.PatternArt(item.request.project, artOpts), item.ui?.color || "Petal")}</div><div class="studio-card-body"><span class="badge">${item.sample ? "Sample settings" : "Saved project"}</span><h3 style="margin-top:10px">${esc(item.title)}</h3><p class="small muted" style="margin-bottom:5px">${esc(p.name)} · Level ${item.request.level}<br>${new Date(item.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</p><div class="actions">${button("Open", 'data-open-project="' + esc(item.id) + '"', "primary")}${button("Rename", 'data-rename-project="' + esc(item.id) + '"', "tertiary")}${button("Delete", 'data-delete-project="' + esc(item.id) + '"', "tertiary")}</div></div></article>`;
            })
            .join("")}</div>`
        : `<section class="studio-empty glass"><span class="route-icon">${icon("studio")}</span><h2>A space for your next make.</h2><p class="lede" style="margin:0 auto">Save a pattern when it feels like a good beginning. Your measurements and settings will be ready when you come back.</p><div class="actions">${button("Find a project " + icon("arrow"), 'data-route="home"')}</div></section>`
    }<p class="studio-foot">Saved only on this browser and device. Clearing browser data removes these projects. Export a backup before changing devices. Reference photos, conversations and generated PDFs are not stored or included in backups. Keep exported measurements somewhere private. Up to 50 projects.</p>`;
  }
  function guide() {
    return `${heading("A little guide to making", "From an idea<br>to <em>“I made this.”</em>", "A thoughtful starting point, real measurements, and a little patience. Here’s what happens along the way.", false)}<div class="guide-grid"><section class="glass guide-step"><span class="step-number">1</span><h3>Find your starting shape</h3><p>Take the quiz, upload a photo for local type matching, talk with the offline guide, or open the builder. All roads lead to one of seven supported drafts.</p></section><section class="glass guide-step"><span class="step-number">2</span><h3>Make it your own</h3><p>Enter actual measurements, choose the supported details, and set your instruction level. A concept illustration helps you picture the result.</p></section><section class="glass guide-step"><span class="step-number">3</span><h3>Check, print, make</h3><p>The engine calculates and checks your draft, then produces a PDF with instructions and a cutting plan. Check print scale and make a test version.</p></section></div><section class="glass panel" style="margin-top:22px"><div class="guide-print"><div class="paper-diagram" aria-hidden="true"><span class="paper-square">4 in</span></div><div><span class="eyebrow">A small check that matters</span><h2>Print the PDF, at 100%.</h2><p class="small muted" style="margin-bottom:0">For tiled patterns, print the PDF’s check page first at Actual size. Its test square must measure 4 inches (10.16 cm). If it doesn’t, adjust your printer settings before printing the rest. The illustration on this website is never a cutting template.</p></div></div></section><section class="glass faq"><span class="eyebrow">Good things to know</span><h2>A few answers before you begin.</h2>${[
      [
        "Which patterns can I actually make?",
        "Seven parametric drafts: elastic-waist pants or shorts, a full- or half-circle skirt, a gathered skirt with optional pockets, an A-line or pencil skirt with optional lining, a boxy woven top, a boxed-bottom tote, and an envelope pillow cover. Only the options shown for each draft affect its geometry.",
      ],
      [
        "What does “checked” mean?",
        "The engine checks its geometric relationships, seam matches and applicable dimensions. For tiled patterns, it also rasterises the PDF to check the test square and piece dimensions. This does not validate fit on your body, fabric drape, construction quality, or the experience of following the instructions. These drafts have not yet been physically sewn or fit-tested. Make a test version first.",
      ],
      [
        "Can I make a pattern from any photo or chat request?",
        "Almost — for the seven supported drafts. A photo is classified locally in your browser (silhouette matching, not an LLM or cloud vision API) so the studio can suggest the closest shape. You confirm the draft, enter your measurements, and the engine drafts that pattern. Photos do not invent new constructions such as jackets, dresses, set-in sleeves, hats or quilts.",
      ],
      [
        "Why does my PDF have no tiled pattern pages?",
        "The envelope pillow and the gathered skirt with pockets turned off are made from rectangles. Their PDFs provide a cutting list and construction guide, so no tiles or test-square page are needed. Measure and cut the listed rectangular dimensions.",
      ],
      [
        "How does the fabric estimate work?",
        "The engine creates a checked cutting layout for the main fabric at your entered usable width. It is a planning estimate. Account separately for shrinkage, directional prints, print matching, lining and interfacing as relevant to your project. Read the booklet before buying or cutting fabric.",
      ],
      [
        "Where do my measurements and photos go?",
        "Measurements and settings stay in your tab until you preview a draft, generate a PDF, or explicitly save to My studio. Draft previews and PDF generation send the title, measurements and supported settings to this app’s server, which cleans up temporary output after responding. Saving stores project settings and notes in this browser. Photos are classified only in your browser and are never uploaded for vision; chat and notes are never sent to the engine. Photos and chat are not included in studio backups.",
      ],
      [
        "Are my projects synced to an account?",
        "No. My studio uses this browser’s local storage. Export a JSON backup to keep your saved projects or move them to another device. Generated PDFs must be downloaded separately. Clearing browser data removes saved projects.",
      ],
      [
        "Which print formats are available?",
        "US Letter and A4 tiled PDF, with a booklet and cutting plan. SVG, A0, large-format PDF and custom printer tile sizes are not implemented in this release.",
      ],
      [
        "Why do instructions have five choices and ten levels?",
        "The five friendly experience choices select levels 1, 3, 5, 7 and 9. The advanced control lets you select any original engine level from 1 to 10. Higher levels use more concise sewing terminology. The geometry stays the same.",
      ],
      [
        "How did Pattern Engine and Miette come together?",
        "Pattern Engine supplies the original seven drafting functions, geometric checks, instructions and PDF workflow. The blush-and-mauve studio experience is reconstructed from Miette’s recovered product specification and its now-recovered original HTML. The original mobile layout, palette and useful interactions have been adapted to the working engine; this is a combined app, not a byte-for-byte copy. The original Pattern Engine archive and source provenance are included in the project bundle.",
      ],
    ]
      .map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`)
      .join(
        "",
      )}</section><div class="actions">${button("Find my next make " + icon("arrow"), 'data-route="home"')}</div>`;
  }

  function validSaved(item) {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw Error("Each saved project must be an object.");
    if (typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id))
      throw Error("A saved project has an invalid ID.");
    if (
      typeof item.title !== "string" ||
      !item.title.trim() ||
      item.title.length > 80 ||
      !validTitle(item.title)
    )
      throw Error("A saved project has an invalid title.");
    if (
      typeof item.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(item.updatedAt))
    )
      throw Error("A saved project has an invalid date.");
    if (typeof item.notes !== "string" || item.notes.length > 4000)
      throw Error("Project notes must be text of 4,000 characters or fewer.");
    if (typeof item.sample !== "boolean")
      throw Error("A project is missing its sample-measurement label.");
    const r = item.request;
    if (!r || typeof r !== "object" || Array.isArray(r))
      throw Error("A saved project has no valid request.");
    const allowed = [
      "project",
      "level",
      "units",
      "paper",
      "fabric_width",
      "name",
      "measurements",
      "options",
    ];
    if (Object.keys(r).some((k) => !allowed.includes(k)))
      throw Error("A saved request contains unknown settings.");
    const errors = validateRequest(r, false);
    if (errors.length) throw Error(errors[0]);
    if (
      item.ui !== undefined &&
      (!item.ui ||
        typeof item.ui !== "object" ||
        Array.isArray(item.ui) ||
        Object.keys(item.ui).some((k) => k !== "color") ||
        typeof item.ui.color !== "string" ||
        !Object.hasOwn(PALETTE, item.ui.color))
    )
      throw Error("A saved project has an invalid color intention.");
    return {
      ...(item.ui ? { ui: { color: item.ui.color } } : {}),
      id: item.id,
      title: item.title.trim(),
      updatedAt: new Date(item.updatedAt).toISOString(),
      notes: item.notes,
      sample: item.sample,
      request: JSON.parse(JSON.stringify(r)),
    };
  }
  function parseStudio(raw) {
    if (
      typeof raw !== "string" ||
      raw.length > 512000 ||
      new Blob([raw]).size > 512000
    )
      throw Error("Backup is too large (maximum 500 KB).");
    const data = JSON.parse(raw);
    if (
      !data ||
      data.version !== 1 ||
      !Array.isArray(data.projects) ||
      data.projects.length > 50
    )
      throw Error(
        "Choose a Pattern Engine version 1 backup with no more than 50 projects.",
      );
    const projects = data.projects.map(validSaved);
    if (new Set(projects.map((p) => p.id)).size !== projects.length)
      throw Error("Backup contains duplicate project IDs.");
    return projects;
  }
  function loadStudio() {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) S.studio = parseStudio(raw);
    } catch (e) {
      S.storageError =
        "Saved projects could not be read. Your browser data has not been changed. Import a valid backup or save a new project to start a new collection.";
    }
  }
  function storeStudio(items) {
    if (items.length > 50)
      throw Error(
        "Your studio is full. Export a backup or delete a project before adding another.",
      );
    // A saved collection must remain importable after the readable JSON export.
    const backupSize = new Blob([
      JSON.stringify(
        { version: 1, exportedAt: new Date().toISOString(), projects: items },
        null,
        2,
      ),
    ]).size;
    if (backupSize > 512000)
      throw Error(
        "Your studio is too large for a 500 KB backup. Shorten notes or export and remove projects before adding more.",
      );
    try {
      localStorage.setItem(
        STORE,
        JSON.stringify({ version: 1, projects: items }),
      );
    } catch (e) {
      throw Error(
        "This browser could not save your project. Storage may be disabled or full. Export your current studio before clearing anything.",
      );
    }
    S.studio = items;
    S.storageError = "";
  }
  function validTitle(name) {
    return (
      typeof name === "string" &&
      name.length >= 1 &&
      name.length <= 80 &&
      /^[A-Za-z0-9 _.,'()\-]+$/.test(name)
    );
  }
  function promptName(action, id = null) {
    const item = id ? S.studio.find((p) => p.id === id) : null;
    namingAction = { action, id };
    $("#dialog-title").textContent =
      action === "rename" ? "Rename your project" : "Name your project";
    const input = $("#project-name");
    input.value = item ? item.title : S.name || project().name;
    input.setCustomValidity("");
    $("#name-dialog").showModal();
    input.focus();
    input.select();
  }
  function finishName() {
    const value = $("#project-name").value.trim();
    if (!validTitle(value)) {
      $("#project-name").setCustomValidity(
        "Use 1–80 basic letters, numbers, spaces, or . , ' ( ) - in the project name.",
      );
      $("#project-name").reportValidity();
      return false;
    }
    try {
      if (namingAction.action === "rename") {
        const items = S.studio.map((item) =>
          item.id === namingAction.id
            ? {
                ...item,
                title: value,
                request: { ...item.request, name: value },
                updatedAt: new Date().toISOString(),
              }
            : item,
        );
        storeStudio(items);
        if (S.currentStudioId === namingAction.id) {
          if (S.name !== value) changed();
          S.name = value;
        }
        toast("Project renamed.");
      } else {
        const req = request();
        req.name = value;
        const errors = validateRequest(req, false);
        if (errors.length) throw Error(errors[0]);
        const existing =
          namingAction.action !== "copy" &&
          S.studio.find((item) => item.id === S.currentStudioId);
        const saved = {
          id: existing?.id || crypto.randomUUID(),
          title: value,
          updatedAt: new Date().toISOString(),
          request: req,
          notes: S.notes,
          sample: S.sample,
          ui: { color: S.color },
        };
        storeStudio(
          existing
            ? S.studio.map((item) => (item.id === existing.id ? saved : item))
            : [...S.studio, saved],
        );
        S.currentStudioId = saved.id;
        if (S.name !== value) changed();
        S.name = value;
        toast("Saved to your studio on this browser.");
      }
      $("#name-dialog").close();
      namingAction = null;
      if (S.route === "studio") render(false);
      return true;
    } catch (e) {
      $("#project-name").setCustomValidity(e.message);
      $("#project-name").reportValidity();
      return false;
    }
  }
  function openProject(id) {
    const item = S.studio.find((p) => p.id === id);
    if (!item) return;
    changed();
    const r = item.request;
    S.currentStudioId = item.id;
    S.color = item.ui?.color || "Petal";
    S.workspaceTab = "design";
    S.project = r.project;
    S.units = r.units;
    S.level = r.level;
    S.paper = r.paper;
    S.fabric_width = r.fabric_width;
    S.name = item.title;
    S.measurements = { ...r.measurements };
    S.options = {
      [r.project]: { ...defaultOptions(project(r.project)), ...r.options },
    };
    S.notes = item.notes;
    S.sample = item.sample;
    navigate("workspace");
    toast("Project opened. Generate a fresh PDF when ready.");
  }
  function downloadJSON() {
    const data = JSON.stringify(
      { version: 1, exportedAt: new Date().toISOString(), projects: S.studio },
      null,
      2,
    );
    const url = URL.createObjectURL(
      new Blob([data], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      "pattern-engine-studio-" +
      new Date().toISOString().slice(0, 10) +
      ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast("Studio backup exported. Keep it somewhere private.");
  }
  function importStudioText(raw) {
    const incoming = parseStudio(raw);
    const items = [...S.studio];
    let count = 0;
    incoming.forEach((item) => {
      const existing = items.find((x) => x.id === item.id);
      if (existing) {
        if (JSON.stringify(existing) === JSON.stringify(item)) return;
        item = { ...item, id: crypto.randomUUID() };
      }
      items.push(item);
      count++;
    });
    storeStudio(items);
    render(false);
    toast(
      count
        ? `Imported ${count} project${count === 1 ? "" : "s"}. Existing projects were kept.`
        : "These projects are already in your studio.",
    );
  }
  async function importStudio(file) {
    if (!file) return;
    try {
      if (file.size > 512000)
        throw Error("Backup is too large (maximum 500 KB).");
      importStudioText(await file.text());
    } catch (e) {
      toast("Import not applied: " + e.message);
    }
  }
  function openPasteBackup() {
    $("#backup-json").value = "";
    $("#paste-error").textContent = "";
    $("#paste-error").hidden = true;
    $("#paste-dialog").showModal();
    $("#backup-json").focus();
  }
  function importPastedBackup() {
    try {
      importStudioText($("#backup-json").value);
      $("#paste-dialog").close();
    } catch (e) {
      $("#paste-error").textContent = "Import not applied: " + e.message;
      $("#paste-error").hidden = false;
    }
  }
  function switchUnits(unit) {
    if (!["in", "cm"].includes(unit) || unit === S.units) return;
    const factor = unit === "cm" ? 2.54 : 1 / 2.54;
    Object.keys(S.measurements).forEach((k) => {
      const v = S.measurements[k];
      if (v !== "" && v !== null && v !== undefined)
        S.measurements[k] = round(Number(v) * factor);
    });
    S.catalog.projects.forEach((p) => {
      const values = S.options[p.id];
      if (!values) return;
      p.options
        .filter((o) => o.length)
        .forEach((o) => {
          if (values[o.key] !== "" && values[o.key] !== undefined)
            values[o.key] = round(Number(values[o.key]) * factor);
        });
    });
    S.units = unit;
    changed();
    render(false);
  }
  function updatePreview() {
    for (const id of ["#builder-art", "#workspace-art"]) {
      const el = $(id);
      if (el) el.innerHTML = art();
    }
    const paper = $("#preview-paper");
    if (paper) paper.textContent = S.paper === "a4" ? "A4" : "US Letter";
    const level = $("#preview-level");
    if (level) level.textContent = "Level " + S.level + " of 10";
    const output = $("#preview-output");
    if (output)
      output.textContent = rectanglesOnly()
        ? "Cutting list + guide"
        : "Tiled PDF + guide";
    const description = $("#print-output-description");
    if (description)
      description.textContent =
        (rectanglesOnly()
          ? "This design produces a rectangular cutting list and instruction booklet."
          : "Includes tiled pieces, a scale-check page, instructions and cutting plan.") +
        " SVG and large-format PDF export are not included in this version.";
    const result = $("#generation-result");
    if (result) result.innerHTML = generationResult();
  }
  async function generate() {
    if (S.generation) return;
    const req = request();
    if (S.sample) req.name = ("SAMPLE - " + req.name).slice(0, 80);
    const errors = validateRequest(req);
    if (errors.length) {
      S.error = errors.join("\n");
      updatePreview();
      $("#generation-result")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    S.error = "";
    if (S.result) {
      URL.revokeObjectURL(S.result.url);
      S.result = null;
    }
    const revision = S.revision;
    S.generation = { revision };
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 115000);
    const b = $("#generate-button");
    if (b) {
      b.disabled = true;
      b.textContent = "Checking your pattern…";
    }
    updatePreview();
    try {
      const response = await fetch("/api/pattern", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
        signal: controller.signal,
      });
      if (!response.ok) {
        let message = "The pattern could not be generated.";
        try {
          const err = await response.json();
          message =
            typeof err.detail === "string"
              ? err.detail
              : JSON.stringify(err.detail);
        } catch (_) {}
        throw Error(message);
      }
      if (
        !(response.headers.get("content-type") || "").includes(
          "application/pdf",
        )
      )
        throw Error(
          "The server returned an unexpected file type. No download was created.",
        );
      const blob = await response.blob();
      if (blob.size < 100)
        throw Error("The returned PDF was empty. Please try again.");
      if (S.revision !== revision) {
        toast(
          "Settings changed during generation. Generate again for the current settings.",
        );
        return;
      }
      const filename =
        (response.headers.get("content-disposition") || "").match(
          /filename="([A-Za-z0-9_.-]+)"/,
        )?.[1] || "pattern-engine.pdf";
      S.result = {
        url: URL.createObjectURL(blob),
        filename,
        name: req.name,
        sample: S.sample,
        rectangles:
          response.headers.get("x-pattern-validation") ===
          "rectangle-cutting-plan",
        pages: response.headers.get("x-pattern-pages"),
      };
      toast("Your checked pattern PDF is ready.");
    } catch (e) {
      if (S.revision === revision)
        S.error =
          e.name === "AbortError"
            ? "The request took longer than expected and was stopped. Please try again. No unverified PDF was offered."
            : e.message;
    } finally {
      clearTimeout(timer);
      S.generation = null;
      if (S.route === "workspace") {
        updatePreview();
        const b = $("#generate-button");
        if (b) {
          b.disabled = false;
          b.innerHTML = icon("download") + " Generate my checked PDF";
        }
        $("#generation-result")?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }
  async function classifyPhoto(url) {
    S.photoClassifying = true;
    S.photoGuesses = null;
    S.photoVisionNote = "";
    render(false);
    try {
      if (!globalThis.PatternVision?.classify) {
        S.photoVisionNote =
          "Local vision is unavailable in this browser session. Choose a draft manually.";
        return;
      }
      const result = await PatternVision.classify(url);
      S.photoGuesses = Array.isArray(result.guesses) ? result.guesses : [];
      S.photoVisionNote = result.note || "";
      if (S.photoGuesses[0]?.id) {
        S.photoDraft = S.photoGuesses[0].id;
        toast(
          `Looks like ${S.photoGuesses[0].name} — confirm or pick another.`,
        );
      }
    } catch (e) {
      S.photoGuesses = null;
      S.photoVisionNote =
        "Local vision could not read this photo. Choose the closest supported draft.";
    } finally {
      S.photoClassifying = false;
      render(false);
    }
  }
  async function addPhoto(file) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast("Choose a PNG, JPEG or WebP image.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast("Choose a photo smaller than 8 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      if (img.naturalWidth * img.naturalHeight > 40000000)
        throw Error("too large");
      if (S.photo) URL.revokeObjectURL(S.photo);
      S.photo = url;
      S.photoName = file.name;
      S.photoGuesses = null;
      S.photoVisionNote = "";
      render(false);
      await classifyPhoto(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      toast("This image could not be opened. Try a smaller PNG, JPEG or WebP.");
    }
  }
  function render(focus = true) {
    if (!S.catalog) return;
    const previousScroll = $("#main").scrollTop || 0;
    const previousFocus = document.activeElement;
    const focusId = !focus && previousFocus?.id;
    const focusData =
      !focus && previousFocus?.dataset ? { ...previousFocus.dataset } : null;
    const route = location.hash.replace("#", "") || "home";
    if (route !== S.route) {
      if (!S.navigatingBack) {
        // A browser Back action already chose the previous hash. Consume that
        // entry so the in-app Back control does not send the user forward again.
        if (S.routeHistory.at(-1) === route) S.routeHistory.pop();
        else S.routeHistory.push(S.route);
      }
      if (S.routeHistory.length > 30) S.routeHistory.shift();
      S.navigatingBack = false;
    }
    S.route = [
      "home",
      "quiz",
      "photo",
      "builder",
      "chat",
      "workspace",
      "studio",
      "guide",
    ].includes(route)
      ? route
      : "home";
    const screens = {
      home,
      quiz,
      photo,
      builder,
      chat,
      workspace,
      studio,
      guide,
    };
    $("#main").innerHTML = screens[S.route]();
    $$("[data-nav]").forEach((link) => {
      const current =
        link.dataset.nav === S.route ||
        (link.dataset.nav === "home" &&
          ["quiz", "photo", "builder", "chat"].includes(S.route));
      if (current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.title =
      (S.route === "home"
        ? "Your next handmade thing"
        : {
            quiz: "Find my idea",
            photo: "Photo reference",
            builder: "Component builder",
            chat: "Sewing guide",
            workspace: "Pattern workspace",
            studio: "My studio",
            guide: "How it works",
          }[S.route]) + " — Pattern Engine";
    if (!focus) {
      $("#main").scrollTop = previousScroll;
      const focusTarget = focusId
        ? document.getElementById?.(focusId)
        : focusData
          ? $$("button").find(
              (el) =>
                Object.keys(focusData).length &&
                Object.entries(focusData).every(
                  ([k, v]) => el.dataset[k] === v,
                ),
            )
          : null;
      focusTarget?.focus({ preventScroll: true });
    }
    if (focus) {
      $("#main").scrollTop = 0;
      window.scrollTo({ top: 0, behavior: "instant" });
      $("#main").focus({ preventScroll: true });
    }
  }
  document.addEventListener("click", (event) => {
    const el = event.target.closest("button,[data-route]");
    if (!el || el.disabled || !S.catalog) return;
    const d = el.dataset;
    if (
      d.workspaceTab &&
      ["design", "pieces", "instructions"].includes(d.workspaceTab)
    ) {
      S.workspaceTab = d.workspaceTab;
      render(false);
      $("#tab-" + d.workspaceTab)?.focus({ preventScroll: true });
      return;
    }
    if (d.color && Object.hasOwn(PALETTE, d.color)) {
      S.color = d.color;
      render(false);
      return;
    }
    if (
      d.photoKeep &&
      ["Silhouette", "Neckline", "Sleeves", "Details"].includes(d.photoKeep)
    ) {
      S.photoKeep = S.photoKeep.includes(d.photoKeep)
        ? S.photoKeep.filter((x) => x !== d.photoKeep)
        : [...S.photoKeep, d.photoKeep];
      render(false);
      return;
    }
    if (
      d.photoGuess &&
      S.catalog.projects.some((p) => p.id === d.photoGuess)
    ) {
      S.photoDraft = d.photoGuess;
      render(false);
      return;
    }
    if (d.route) {
      navigate(d.route);
      return;
    }
    if (d.choose) {
      setProject(d.choose);
      navigate("workspace");
      return;
    }
    if (d.builderProject) {
      setProject(d.builderProject);
      render(false);
      return;
    }
    if (d.unit) {
      switchUnits(d.unit);
      return;
    }
    if (d.level) {
      S.level = Number(d.level);
      changed();
      render(false);
      return;
    }
    if (d.quizAnswer) {
      const q = quizQuestions()[S.quiz.step];
      if (q.key === "category" && S.quiz.answers.category !== d.quizAnswer) {
        S.quiz.answers = { category: d.quizAnswer };
      } else S.quiz.answers[q.key] = d.quizAnswer;
      render(false);
      return;
    }
    if (d.recommendation !== undefined) {
      const r = recommendations()[Number(d.recommendation)];
      if (!r) return;
      const options = Object.fromEntries(
        Object.entries(r.options).map(([k, v]) => [
          k,
          project(r.id).options.find((o) => o.key === k)?.length
            ? displayed(v)
            : v,
        ]),
      );
      setProject(r.id, options);
      S.level = Number(S.quiz.answers.experience) || 3;
      S.notes =
        Object.entries(S.quiz.answers)
          .map(([k, v]) => `${k}: ${v}`)
          .join("\n") +
        "\nSuggested concept: " +
        r.name +
        "\n" +
        r.detail;
      S.name = r.name;
      S.sample = false;
      S.measurements = {};
      if (r.measurements)
        S.notes +=
          "\nSuggested design dimensions (inches, not body measurements): " +
          Object.entries(r.measurements)
            .map(([k, v]) => k + " " + v)
            .join(", ");
      navigate("workspace");
      return;
    }
    if (d.chatPrompt) {
      sendChat(d.chatPrompt);
      return;
    }
    if (d.chatProject) {
      setProject(d.chatProject);
      S.notes = (
        "Conversation inspiration (notes do not change cutting geometry)\n" +
        S.chat
          .filter((m) => m.role === "user")
          .map((m) => m.text)
          .join("\n")
      ).slice(0, 4000);
      navigate("workspace");
      return;
    }
    if (d.openProject) {
      openProject(d.openProject);
      return;
    }
    if (d.renameProject) {
      promptName("rename", d.renameProject);
      return;
    }
    if (d.deleteProject) {
      const item = S.studio.find((x) => x.id === d.deleteProject);
      if (
        item &&
        window.confirm(
          `Delete “${item.title}” from this browser? Export a backup first if you want to keep it.`,
        )
      ) {
        try {
          storeStudio(S.studio.filter((x) => x.id !== item.id));
          if (S.currentStudioId === item.id) S.currentStudioId = null;
          render(false);
          toast("Project deleted from this browser.");
        } catch (e) {
          toast(e.message);
        }
      }
      return;
    }
    switch (d.action) {
      case "quiz-next":
        if (S.quiz.answers[quizQuestions()[S.quiz.step].key]) {
          S.quiz.step++;
          render();
        }
        break;
      case "quiz-back":
        S.quiz.step = Math.max(0, S.quiz.step - 1);
        render();
        break;
      case "quiz-refine":
        S.quiz.step = 8;
        render();
        break;
      case "quiz-reset":
        S.quiz = { step: 0, answers: {} };
        render();
        break;
      case "remove-photo":
        if (S.photo) URL.revokeObjectURL(S.photo);
        S.photo = null;
        S.photoName = "";
        S.photoGuesses = null;
        S.photoClassifying = false;
        S.photoVisionNote = "";
        render(false);
        break;
      case "use-reference":
        setProject(S.photoDraft);
        S.notes = (
          "Reference brief (local silhouette classification + your confirmation)\nPreserve: " +
          [...S.photoKeep, S.photoPreserve].filter(Boolean).join(", ") +
          "\nChange: " +
          S.photoChange +
          "\nSelected starting draft: " +
          project().name +
          (S.photoGuesses?.length
            ? "\nVision top matches: " +
              S.photoGuesses
                .map((g) => `${g.name} (${Math.round(clamp01(g.score) * 100)}%)`)
                .join(", ")
            : "")
        ).slice(0, 4000);
        navigate("workspace");
        break;
      case "go-back":
        S.navigatingBack = true;
        navigate(S.routeHistory.pop() || "home");
        break;
      case "appearance":
        $("#appearance-dialog").showModal();
        break;
      case "toggle-solid":
        S.solid = !S.solid;
        $("#app-shell").classList.toggle("solid-glass", S.solid);
        $("#surface-toggle").setAttribute("aria-pressed", String(S.solid));
        $("#surface-toggle").textContent = S.solid
          ? "Restore translucent glass"
          : "Use calmer, solid surfaces";
        break;
      case "preview-pattern":
        previewPattern();
        break;
      case "generate-pdf":
        generate();
        break;
      case "reset-builder":
        S.options[S.project] = defaultOptions(project());
        S.color = "Petal";
        changed();
        render(false);
        toast("A fresh start for this shape. Your measurements are kept.");
        break;
      case "save-copy":
        promptName("copy");
        break;
      case "save":
        promptName("save");
        break;
      case "export-studio":
        downloadJSON();
        break;
      case "import-studio":
        $("#studio-import").click();
        break;
      case "paste-studio":
        openPasteBackup();
        break;
    }
  });
  document.addEventListener("input", (event) => {
    const el = event.target,
      d = el.dataset;
    if (!S.catalog) return;
    if (d.measure) {
      S.measurements[d.measure] = el.value;
      changed();
      updatePreview();
      return;
    }
    if (d.option) {
      const o = project().options.find((x) => x.key === d.option);
      opts()[o.key] =
        o.type === "boolean"
          ? el.checked
          : o.type === "select"
            ? o.choices.find((c) => String(c.value) === el.value)?.value
            : el.value;
      changed();
      updatePreview();
      return;
    }
    if (el.hasAttribute("data-fabric-width")) {
      S.fabric_width = el.value;
      changed();
      updatePreview();
      return;
    }
    switch (el.id) {
      case "workspace-name":
        S.name = el.value;
        changed();
        updatePreview();
        break;
      case "project-notes":
        S.notes = el.value;
        break;
      case "photo-preserve":
        S.photoPreserve = el.value;
        break;
      case "photo-change":
        S.photoChange = el.value;
        break;
      case "project-name":
        el.setCustomValidity("");
        break;
    }
  });
  document.addEventListener("change", (event) => {
    const el = event.target;
    if (!S.catalog) return;
    switch (el.id) {
      case "workspace-project":
        setProject(el.value);
        if (S.sample)
          project().measurements.forEach(
            (f) => (S.measurements[f.key] = displayed(f.default)),
          );
        render(false);
        break;
      case "sample-toggle":
        S.sample = el.checked;
        S.measurements = {};
        if (S.sample)
          project().measurements.forEach(
            (f) => (S.measurements[f.key] = displayed(f.default)),
          );
        changed();
        render(false);
        break;
      case "exact-level":
        S.level = Number(el.value);
        changed();
        render(false);
        break;
      case "paper":
        S.paper = el.value;
        changed();
        updatePreview();
        break;
      case "photo-draft":
        S.photoDraft = el.value;
        break;
      case "photo-file":
        addPhoto(el.files[0]);
        break;
      case "studio-import":
        importStudio(el.files[0]);
        break;
    }
  });
  document.addEventListener("submit", (event) => {
    if (event.target.id === "pattern-form") {
      event.preventDefault();
      generate();
    } else if (event.target.id === "chat-form") {
      event.preventDefault();
      sendChat($("#chat-message").value);
    } else if (event.target.id === "paste-form") {
      if (event.submitter?.value === "cancel") return;
      event.preventDefault();
      importPastedBackup();
    } else if (event.target.id === "name-form") {
      if (event.submitter?.value === "cancel") return;
      event.preventDefault();
      finishName();
    }
  });
  $("#name-dialog").addEventListener("close", () => {
    namingAction = null;
  });
  $("#paste-dialog").addEventListener("close", () => {
    $("#backup-json").value = "";
    $("#paste-error").textContent = "";
    $("#paste-error").hidden = true;
  });
  document.addEventListener("dragstart", (event) => {
    const tile = event.target.closest?.("[data-builder-project]");
    if (tile && IDS.includes(tile.dataset.builderProject))
      event.dataTransfer?.setData(
        "text/pattern-engine-project",
        tile.dataset.builderProject,
      );
  });
  document.addEventListener("dragover", (event) => {
    const canvas = event.target.closest?.("#builder-art");
    if (
      canvas &&
      Array.from(event.dataTransfer?.types || []).includes(
        "text/pattern-engine-project",
      )
    ) {
      event.preventDefault();
      canvas.classList.add("dragover");
    }
  });
  document.addEventListener("dragleave", (event) => {
    const canvas = event.target.closest?.("#builder-art");
    if (canvas && !canvas.contains(event.relatedTarget))
      canvas.classList.remove("dragover");
  });
  document.addEventListener("drop", (event) => {
    const canvas = event.target.closest?.("#builder-art");
    if (!canvas) return;
    event.preventDefault();
    canvas.classList.remove("dragover");
    const id = event.dataTransfer?.getData("text/pattern-engine-project");
    if (IDS.includes(id)) {
      setProject(id);
      render(false);
      toast("Starting shape updated. Choose its supported details below.");
    }
  });
  document.addEventListener("dragover", (event) => {
    const zone = event.target.closest?.("#reference-drop");
    if (zone) {
      event.preventDefault();
      zone.classList.add("dragover");
    }
  });
  document.addEventListener("dragleave", (event) => {
    const zone = event.target.closest?.("#reference-drop");
    if (zone && !zone.contains(event.relatedTarget))
      zone.classList.remove("dragover");
  });
  document.addEventListener("drop", (event) => {
    const zone = event.target.closest?.("#reference-drop");
    if (!zone) return;
    event.preventDefault();
    zone.classList.remove("dragover");
    const file = event.dataTransfer?.files?.[0];
    if (file) addPhoto(file);
  });
  document.addEventListener("keydown", (event) => {
    if (!event.target.dataset?.workspaceTab) return;
    const tabs = ["design", "pieces", "instructions"],
      index = tabs.indexOf(S.workspaceTab);
    let next;
    if (event.key === "ArrowRight") next = tabs[(index + 1) % 3];
    if (event.key === "ArrowLeft") next = tabs[(index + 2) % 3];
    if (event.key === "Home") next = tabs[0];
    if (event.key === "End") next = tabs[2];
    if (next) {
      event.preventDefault();
      S.workspaceTab = next;
      render(false);
      $("#tab-" + next)?.focus({ preventScroll: true });
    }
  });
  window.addEventListener("hashchange", () => render());
  window.addEventListener("beforeunload", () => {
    if (S.photo) URL.revokeObjectURL(S.photo);
    if (S.result) URL.revokeObjectURL(S.result.url);
  });
  async function boot() {
    try {
      const response = await fetch("/api/catalog", {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error("The pattern catalog could not be loaded.");
      const catalog = await response.json();
      if (
        !Array.isArray(catalog.projects) ||
        !IDS.every((id) => catalog.projects.some((p) => p.id === id))
      )
        throw Error("The pattern catalog is incomplete.");
      S.catalog = catalog;
      opts();
      loadStudio();
      render(false);
    } catch (e) {
      $("#main").innerHTML =
        `<section class="loading glass"><span class="eyebrow">A moment to reconnect</span><h2>Your studio couldn’t open.</h2><p>The app’s server is unavailable or its pattern catalog could not be loaded.</p><p class="small muted">If you’re running this locally, start the server using the setup instructions. Opening the HTML file by itself does not run the drafting engine.</p><button class="button primary" id="retry-boot">Try again</button></section>`;
      $("#retry-boot").addEventListener("click", () => {
        location.reload();
      });
    }
  }
  boot();
})();
