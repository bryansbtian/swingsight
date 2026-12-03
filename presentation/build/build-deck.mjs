/* global process, console */
// Builds presentation/SwingSight.pptx from deck-data.json and real app captures.
// Every number on a slide comes from deck-data.json, which collect_data.py reads from
// output/experiments, so the deck cannot drift from the experiment results.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// pptxgenjs is a presentation-only tool, so it is not a project dependency.
const pptxgen = require(process.env.PPTXGENJS_PATH ?? 'pptxgenjs');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const assets = path.join(root, 'assets');
const data = JSON.parse(readFileSync(path.join(here, 'deck-data.json'), 'utf8'));
const notes = JSON.parse(readFileSync(path.join(here, 'notes.json'), 'utf8'));
const appResult = JSON.parse(readFileSync(path.join(assets, 'faceon-app-result.json'), 'utf8'));

const INK = '1B2420';
const MUTED = '5E6B64';
const GREEN = '1F4D3A';
const SAGE = '8DB49B';
const MIST = 'EEF3EF';
const LINE = 'D5DDD7';
const ORANGE = 'D9822B';
const GRAY = 'A3ACA7';
const WHITE = 'FFFFFF';
const FONT = 'Calibri';

// Speaking pace used to check that notes fit each slide's time budget.
const WORDS_PER_MINUTE = 150;

function formatNotes(entry) {
  return entry.parts.map((part) => `${part.speaker}: ${part.text}`).join('\n\n');
}

function wordCount(value) {
  return value.split(/\s+/).filter(Boolean).length;
}

function writeSpeakerNotes() {
  const lines = ['# SwingSight Speaker Notes', ''];
  lines.push(`Target: 5 minutes. Pace assumed: ${WORDS_PER_MINUTE} words per minute.`, '');
  const totals = {};
  let totalSeconds = 0;
  let totalWords = 0;
  notes.forEach((entry, index) => {
    const words = entry.parts.reduce((sum, part) => sum + wordCount(part.text), 0);
    const estimate = Math.round((words / WORDS_PER_MINUTE) * 60);
    totalSeconds += entry.seconds;
    totalWords += words;
    lines.push(`## Slide ${index + 1}: ${entry.title}`, '');
    lines.push(`Budget: ${entry.seconds} s. Script: ${words} words, about ${estimate} s.`, '');
    entry.parts.forEach((part) => {
      const share = Math.round((wordCount(part.text) / words) * entry.seconds);
      totals[part.speaker] = (totals[part.speaker] ?? 0) + share;
      lines.push(`**${part.speaker}** (about ${share} s): ${part.text}`, '');
    });
  });
  lines.push('## Speaking Split', '');
  lines.push('| Speaker | Approximate Time |', '| --- | --- |');
  Object.entries(totals).forEach(([speaker, seconds]) => {
    lines.push(`| ${speaker} | ${seconds} s |`);
  });
  const estimateTotal = Math.round((totalWords / WORDS_PER_MINUTE) * 60);
  lines.push(
    '',
    `Total budget: ${totalSeconds} s. Total script: ${totalWords} words, about ${estimateTotal} s.`,
    '',
  );
  writeFileSync(path.join(root, 'speaker-notes.md'), lines.join('\n'));
}

const fixed = (value, digits) => Number(value).toFixed(digits);
const percent = (value) => `${Math.round(value * 100)}%`;
const row = (view, model) =>
  data.carryComparison.find((entry) => entry.View === view && entry.Model === model);

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = 'SwingSight: Camera-Only Golf Launch Monitor';
pres.author = 'Bryan Susanto, Rexell Kurniawan, Chris Chen';
pres.subject = 'EECS 442 Computer Vision Final Project, Fall 2026';
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };

pres.defineSlideMaster({
  title: 'TITLE',
  background: { color: GREEN },
  objects: [],
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: WHITE },
  objects: [
    {
      placeholder: {
        options: {
          name: 'title',
          type: 'title',
          x: 0.6,
          y: 0.32,
          w: 12.1,
          h: 0.8,
          fontFace: FONT,
          fontSize: 34,
          bold: true,
          color: GREEN,
          margin: 0,
          valign: 'middle',
        },
        text: '',
      },
    },
    {
      text: {
        text: 'SwingSight  |  EECS 442 Computer Vision  |  University of Michigan, Fall 2026',
        options: { x: 0.6, y: 7.02, w: 9, h: 0.3, fontSize: 10, color: MUTED, margin: 0 },
      },
    },
  ],
  slideNumber: { x: 12.3, y: 7.02, w: 0.4, h: 0.3, fontSize: 10, color: MUTED, align: 'right' },
});

function addTitle(slide, text) {
  slide.addText(text, { placeholder: 'title' });
}

function card(slide, x, y, w, h, fill, name) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x,
    y,
    w,
    h,
    rectRadius: 0.12,
    fill: { color: fill },
    line: { color: LINE, width: 0.75 },
    objectName: name,
  });
}

function text(slide, value, options) {
  slide.addText(value, { isTextBox: true, fontFace: FONT, color: INK, margin: 0, ...options });
}

function numberCircle(slide, x, y, label, fill) {
  slide.addShape(pres.shapes.OVAL, {
    x,
    y,
    w: 0.5,
    h: 0.5,
    fill: { color: fill },
    line: { color: fill },
  });
  text(slide, label, {
    x,
    y,
    w: 0.5,
    h: 0.5,
    fontSize: 16,
    bold: true,
    color: WHITE,
    align: 'center',
    valign: 'middle',
  });
}

function bullets(items, size) {
  return items.map((item, index) => ({
    text: item,
    options: {
      bullet: { indent: 16 },
      breakLine: index < items.length - 1,
      paraSpaceAfter: 6,
      fontSize: size,
    },
  }));
}

function citation(slide, value) {
  text(slide, value, { x: 0.6, y: 6.66, w: 12.1, h: 0.3, fontSize: 10, color: MUTED });
}

const chartText = {
  catAxisLabelColor: MUTED,
  valAxisLabelColor: MUTED,
  catAxisLabelFontFace: FONT,
  valAxisLabelFontFace: FONT,
  catAxisLabelFontSize: 11,
  valAxisLabelFontSize: 11,
  legendFontFace: FONT,
  legendFontSize: 11,
  legendColor: MUTED,
  titleFontFace: FONT,
  titleColor: INK,
  titleFontSize: 13,
  dataLabelFontFace: FONT,
  dataLabelFontSize: 10,
  dataLabelColor: INK,
  valGridLine: { color: 'E4E8E5', size: 0.5 },
  catGridLine: { style: 'none' },
};

// Slide 1: Title.
{
  const slide = pres.addSlide({ masterName: 'TITLE' });
  text(slide, 'EECS 442 Computer Vision Final Project', {
    x: 0.8,
    y: 1.3,
    w: 6.4,
    h: 0.4,
    fontSize: 16,
    color: 'B9D3C2',
  });
  text(slide, 'SwingSight', {
    x: 0.8,
    y: 1.8,
    w: 6.4,
    h: 1.1,
    fontSize: 60,
    bold: true,
    color: WHITE,
  });
  text(slide, 'Camera-Only Golf Launch Monitor', {
    x: 0.8,
    y: 2.9,
    w: 6.4,
    h: 0.6,
    fontSize: 28,
    color: WHITE,
  });
  text(slide, 'Pose-based swing analysis from a single smartphone video', {
    x: 0.8,
    y: 3.55,
    w: 6.4,
    h: 0.4,
    fontSize: 16,
    color: 'B9D3C2',
  });
  text(slide, 'Bryan Susanto   ·   Rexell Kurniawan   ·   Chris Chen', {
    x: 0.8,
    y: 4.85,
    w: 6.4,
    h: 0.4,
    fontSize: 18,
    color: WHITE,
  });
  text(slide, 'University of Michigan   |   Fall 2026', {
    x: 0.8,
    y: 5.3,
    w: 6.4,
    h: 0.4,
    fontSize: 14,
    color: 'B9D3C2',
  });
  slide.addImage({
    path: path.join(assets, 'crop-dtl-top.png'),
    x: 8.4,
    y: 0.75,
    w: 3.77,
    h: 6.0,
    altText: 'SwingSight skeleton overlay on a down-the-line swing near the top of the backswing',
  });
  slide.addNotes(formatNotes(notes[0]));
}

// Slide 2: Problem and motivation.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Problem And Motivation');
  text(slide, 'Why Camera-Only?', {
    x: 0.6,
    y: 1.35,
    w: 5.9,
    h: 0.4,
    fontSize: 20,
    bold: true,
    color: GREEN,
  });
  text(
    slide,
    bullets(
      [
        'Launch monitors measure ball flight with dedicated radar or high-speed camera hardware',
        'Most golfers practice with only a smartphone',
        'Swing video already records body motion: can it reveal swing phases and carry distance?',
      ],
      16,
    ),
    { x: 0.6, y: 1.85, w: 5.9, h: 2.0, valign: 'top' },
  );
  card(slide, 0.6, 4.15, 5.9, 2.25, MIST, 'Research Question Card');
  text(slide, 'Research Question', {
    x: 0.9,
    y: 4.35,
    w: 5.3,
    h: 0.35,
    fontSize: 14,
    bold: true,
    color: ORANGE,
  });
  text(
    slide,
    'From one 2D smartphone video, can pose estimation (1) locate the eight swing events and (2) predict carry distance for golfers never seen in training?',
    { x: 0.9, y: 4.75, w: 5.3, h: 1.5, fontSize: 18, color: INK, valign: 'top' },
  );
  text(slide, 'Objectives', {
    x: 7.1,
    y: 1.35,
    w: 5.6,
    h: 0.4,
    fontSize: 20,
    bold: true,
    color: GREEN,
  });
  const objectives = [
    ['Track The Golfer', 'MediaPipe Pose landmarks on every video frame'],
    ['Segment The Swing', 'Detect the 8 GolfDB swing events from pose sequences'],
    [
      'Predict Carry, Or Abstain',
      'Train on real launch-monitor labels; enable only if features transfer to phone video',
    ],
  ];
  objectives.forEach(([heading, body], index) => {
    const y = 1.95 + index * 1.5;
    card(slide, 7.1, y, 5.6, 1.25, WHITE, `Objective ${index + 1}`);
    numberCircle(slide, 7.35, y + 0.37, String(index + 1), GREEN);
    text(slide, heading, { x: 8.1, y: y + 0.18, w: 4.4, h: 0.4, fontSize: 17, bold: true });
    text(slide, body, {
      x: 8.1,
      y: y + 0.58,
      w: 4.4,
      h: 0.55,
      fontSize: 14,
      color: MUTED,
      valign: 'top',
    });
  });
  slide.addNotes(formatNotes(notes[1]));
}

// Slide 3: Related work and datasets.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Related Work And Datasets');
  const caddie = data.dataset.views;
  const columns = [
    {
      name: 'MediaPipe Pose [1]',
      role: 'Pretrained 2D Pose Estimator',
      facts: [
        '33 body landmarks per frame (BlazePose)',
        'Pose Landmarker Lite: same model in app and research',
        `Person detected in ${fixed(data.eventSummary.poseDetectionRate * 100, 1)}% of GolfDB frames`,
      ],
      limit: 'Single-view 2D; occluded joints get low visibility',
    },
    {
      name: 'GolfDB And SwingNet [2]',
      role: 'Swing Event Benchmark',
      facts: [
        '1,400 clips with 8 annotated swing events',
        '4 official splits; face-on, down-the-line, other views',
        `SwingNet: RGB MobileNetV2 + BiLSTM, PCE ${fixed(data.eventSummary.swingnetPce, 3)}`,
      ],
      limit: 'No ball or carry labels; non-commercial license',
    },
    {
      name: 'CaddieSet [3]',
      role: 'Swing Features + Launch-Monitor Data',
      facts: [
        `${data.dataset.cleaning.rows.toLocaleString('en-US')} shots from 8 golfers with measured carry`,
        'Per-event features from HRNet joints at 8 events',
        `${caddie.FACEON.shots} face-on + ${caddie.DTL.shots} DTL rows; ${data.dataset.viewOverlap.dtlRowsMatchingFaceonShot} shots in both`,
      ],
      limit: 'No videos or feature equations; carry units undocumented',
    },
  ];
  columns.forEach((column, index) => {
    const x = 0.6 + index * 4.1;
    card(slide, x, 1.35, 3.85, 4.1, MIST, column.name);
    text(slide, column.name, {
      x: x + 0.25,
      y: 1.55,
      w: 3.35,
      h: 0.4,
      fontSize: 18,
      bold: true,
      color: GREEN,
    });
    text(slide, column.role, {
      x: x + 0.25,
      y: 1.95,
      w: 3.35,
      h: 0.3,
      fontSize: 13,
      bold: true,
      color: ORANGE,
    });
    text(slide, bullets(column.facts, 15), {
      x: x + 0.25,
      y: 2.4,
      w: 3.35,
      h: 2.05,
      valign: 'top',
    });
    text(slide, 'Limitation', {
      x: x + 0.25,
      y: 4.5,
      w: 3.35,
      h: 0.28,
      fontSize: 12,
      bold: true,
      color: MUTED,
    });
    text(slide, column.limit, {
      x: x + 0.25,
      y: 4.78,
      w: 3.35,
      h: 0.55,
      fontSize: 13,
      italic: true,
      color: MUTED,
      valign: 'top',
    });
  });
  card(slide, 0.6, 5.65, 12.1, 0.85, WHITE, 'Our Approach');
  text(
    slide,
    [
      { text: 'Our approach: ', options: { bold: true, color: GREEN } },
      {
        text: "replace SwingNet's RGB backbone with a pose-sequence model, and test whether CaddieSet's published features can drive camera-only carry prediction.",
      },
    ],
    { x: 0.85, y: 5.65, w: 11.6, h: 0.85, fontSize: 15, valign: 'middle' },
  );
  citation(
    slide,
    '[1] Bazarevsky et al., BlazePose, CVPRW 2020.   [2] McNally et al., GolfDB, CVPRW 2019.   [3] Jung et al., CaddieSet, CVPRW 2025.',
  );
  slide.addNotes(formatNotes(notes[2]));
}

// Slide 4: Pipeline.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Computer Vision Pipeline');
  const steps = [
    ['Video Input', 'MP4 or MOV, 1 to 20 s'],
    ['Skeletal Tracking', 'MediaPipe Pose, 33 landmarks'],
    ['Normalize + Smooth', 'Centered on hips, scaled by torso, smoothed'],
    ['Swing Phase Detection', 'BiGRU, 8 events, ordered decoding'],
    ['Feature Extraction', 'Joint angles at events + club'],
    ['Carry Prediction', 'Disabled: features do not transfer'],
  ];
  steps.forEach(([heading, body], index) => {
    const x = 0.6 + index * 2.05;
    const disabled = index === steps.length - 1;
    let fill = GREEN;
    let headingColor = WHITE;
    let bodyColor = 'D3E3D8';
    let border = { color: GREEN, width: 0.75 };
    if (disabled) {
      fill = WHITE;
      headingColor = MUTED;
      bodyColor = ORANGE;
      border = { color: GRAY, width: 1.25, dashType: 'dash' };
    }
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x,
      y: 1.35,
      w: 1.8,
      h: 1.25,
      rectRadius: 0.1,
      fill: { color: fill },
      line: border,
      objectName: `Pipeline Step ${index + 1}`,
    });
    text(slide, heading, {
      x: x + 0.1,
      y: 1.43,
      w: 1.6,
      h: 0.5,
      fontSize: 14,
      bold: true,
      color: headingColor,
      align: 'center',
      valign: 'middle',
    });
    text(slide, body, {
      x: x + 0.1,
      y: 1.93,
      w: 1.6,
      h: 0.6,
      fontSize: 11,
      color: bodyColor,
      align: 'center',
      valign: 'top',
    });
    if (index < steps.length - 1) {
      slide.addShape(pres.shapes.LINE, {
        x: x + 1.82,
        y: 1.975,
        w: 0.21,
        h: 0,
        line: { color: GRAY, width: 1.5, endArrowType: 'triangle' },
      });
    }
  });
  slide.addImage({
    path: path.join(assets, 'crop-faceon-top.png'),
    x: 0.6,
    y: 2.95,
    w: 2.86,
    h: 3.56,
    altText: 'App skeleton overlay on a face-on swing',
  });
  slide.addImage({
    path: path.join(assets, 'crop-dtl-top.png'),
    x: 3.66,
    y: 2.95,
    w: 2.24,
    h: 3.56,
    altText: 'App skeleton overlay on a down-the-line swing',
  });
  text(slide, 'Real SwingSight overlays: face-on (left) and down-the-line (right) GolfDB clips', {
    x: 0.6,
    y: 6.56,
    w: 5.3,
    h: 0.35,
    fontSize: 11,
    color: MUTED,
  });
  card(slide, 6.35, 2.95, 6.35, 1.75, MIST, 'Implemented In App');
  text(slide, 'Implemented In The SwingSight App', {
    x: 6.6,
    y: 3.07,
    w: 5.9,
    h: 0.35,
    fontSize: 15,
    bold: true,
    color: GREEN,
  });
  text(
    slide,
    bullets(
      [
        'Upload, private storage, asynchronous CV worker',
        'MediaPipe skeleton overlay on swing playback',
        'Heuristic phases, tempo, 2D measurements; carry abstains',
      ],
      14,
    ),
    { x: 6.6, y: 3.47, w: 5.9, h: 1.15, valign: 'top' },
  );
  card(slide, 6.35, 4.85, 6.35, 1.75, WHITE, 'Research Pipeline');
  text(slide, 'Research Pipeline (Offline, Course Project)', {
    x: 6.6,
    y: 4.97,
    w: 5.9,
    h: 0.35,
    fontSize: 15,
    bold: true,
    color: ORANGE,
  });
  text(
    slide,
    bullets(
      [
        'Learned 8-event detector on pose sequences',
        'CaddieSet-style joint angles at detected events',
        'Golfer-held-out carry models (diagnostic only)',
      ],
      14,
    ),
    { x: 6.6, y: 5.37, w: 5.9, h: 1.15, valign: 'top' },
  );
  slide.addNotes(formatNotes(notes[3]));
}

// Slide 5: Methodology.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Methodology And Training');
  const panels = [
    {
      title: 'Swing Event Detection (GolfDB)',
      color: GREEN,
      rows: [
        ['Input', '13 joints, hip-centered and torso-scaled: positions, velocities, visibility'],
        ['Model', '2-layer bidirectional GRU, 9 classes per frame; mirroring for handedness'],
        ['Baselines', 'App wrist heuristic; published SwingNet weights'],
        ['Protocol', '4 official splits + 4 player-held-out folds; seed 442'],
        ['Metric', 'PCE: event within max(1, (impact - address) / 30) frames'],
      ],
    },
    {
      title: 'Carry Prediction (CaddieSet)',
      color: ORANGE,
      rows: [
        [
          'Features',
          `Per-event angles and ratios (${data.dataset.views.FACEON.featureColumns} face-on, ${data.dataset.views.DTL.featureColumns} DTL) + club`,
        ],
        ['Models', 'Linear Regression, Random Forest, XGBoost (fixed hyperparameters)'],
        ['Baselines', 'Global mean carry; per-club mean carry'],
        ['Protocol', 'Leave-one-golfer-out CV (8 folds); each view modeled separately'],
        ['Metrics', 'MAE, RMSE, R² on pooled out-of-fold predictions'],
      ],
    },
  ];
  panels.forEach((panel, index) => {
    const x = 0.6 + index * 6.2;
    card(slide, x, 1.35, 5.9, 4.25, WHITE, panel.title);
    text(slide, panel.title, {
      x: x + 0.25,
      y: 1.5,
      w: 5.4,
      h: 0.4,
      fontSize: 18,
      bold: true,
      color: panel.color,
    });
    panel.rows.forEach(([label, value], rowIndex) => {
      const y = 2.05 + rowIndex * 0.7;
      text(slide, label, {
        x: x + 0.25,
        y,
        w: 1.15,
        h: 0.62,
        fontSize: 14,
        bold: true,
        color: INK,
        valign: 'top',
      });
      text(slide, value, {
        x: x + 1.45,
        y,
        w: 4.25,
        h: 0.62,
        fontSize: 14,
        color: MUTED,
        valign: 'top',
      });
    });
  });
  card(slide, 0.6, 5.8, 12.1, 1.05, MIST, 'Leakage Prevention');
  text(slide, 'Leakage Prevention', {
    x: 0.85,
    y: 5.95,
    w: 2.4,
    h: 0.75,
    fontSize: 16,
    bold: true,
    color: GREEN,
    valign: 'middle',
  });
  const guards = [
    'Golfer-held-out folds',
    'Imputation and scaling fit per training fold',
    `Views never pooled (${data.dataset.viewOverlap.dtlRowsMatchingFaceonShot} shared shots)`,
    'No tuning on test folds',
  ];
  guards.forEach((guard, index) => {
    const x = 3.25 + index * 2.35;
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
      x,
      y: 6.0,
      w: 2.2,
      h: 0.65,
      rectRadius: 0.08,
      fill: { color: WHITE },
      line: { color: LINE, width: 0.75 },
    });
    text(slide, guard, {
      x: x + 0.1,
      y: 6.0,
      w: 2.0,
      h: 0.65,
      fontSize: 12,
      align: 'center',
      valign: 'middle',
    });
  });
  slide.addNotes(formatNotes(notes[4]));
}

// Slide 6: Results.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Experimental Results');
  const summary = data.eventSummary;
  text(slide, 'Swing Events: Pose Sequences Beat RGB', {
    x: 0.6,
    y: 1.3,
    w: 6.0,
    h: 0.4,
    fontSize: 18,
    bold: true,
    color: GREEN,
  });
  const stats = [
    [fixed(summary.oursPce, 3), 'Ours: Pose BiGRU', ORANGE],
    [fixed(summary.swingnetPce, 3), 'SwingNet (RGB)', GREEN],
    [fixed(summary.heuristicPce, 2), 'App Heuristic*', GRAY],
  ];
  stats.forEach(([value, label, color], index) => {
    const x = 0.6 + index * 2.03;
    card(slide, x, 1.8, 1.88, 1.05, MIST, `Stat ${label}`);
    text(slide, value, {
      x,
      y: 1.83,
      w: 1.88,
      h: 0.6,
      fontSize: 30,
      bold: true,
      color,
      align: 'center',
      valign: 'middle',
    });
    text(slide, label, {
      x,
      y: 2.42,
      w: 1.88,
      h: 0.35,
      fontSize: 12,
      color: MUTED,
      align: 'center',
    });
  });
  slide.addChart(
    pres.charts.BAR,
    [
      { name: 'SwingNet (RGB)', labels: data.events, values: data.eventPce.swingnet },
      { name: 'Ours: Pose BiGRU', labels: data.events, values: data.eventPce.ours },
    ],
    {
      x: 0.5,
      y: 2.95,
      w: 6.2,
      h: 3.6,
      barDir: 'bar',
      barGrouping: 'clustered',
      barGapWidthPct: 60,
      chartColors: [SAGE, ORANGE],
      catAxisOrientation: 'maxMin',
      valAxisMinVal: 0,
      valAxisMaxVal: 1,
      valAxisMajorUnit: 0.25,
      valAxisLabelFormatCode: '0%',
      showLegend: true,
      legendPos: 'b',
      showTitle: true,
      title: 'PCE By Event, GolfDB Split 1 (350 Held-Out Clips)',
      ...chartText,
    },
  );
  text(
    slide,
    `*App heuristic finds a swing in only ${percent(summary.heuristicDetectionRate)} of clips`,
    {
      x: 0.6,
      y: 6.58,
      w: 6.0,
      h: 0.3,
      fontSize: 10,
      color: MUTED,
    },
  );

  text(slide, 'Carry: Pose Barely Beats The Club Average', {
    x: 6.95,
    y: 1.3,
    w: 5.8,
    h: 0.4,
    fontSize: 18,
    bold: true,
    color: ORANGE,
  });
  const scatter = data.scatterDtl;
  const actual = [
    ...scatter.woods.map((point) => point[0]),
    ...scatter.irons.map((point) => point[0]),
  ];
  const woods = [...scatter.woods.map((point) => point[1]), ...scatter.irons.map(() => null)];
  const irons = [...scatter.woods.map(() => null), ...scatter.irons.map((point) => point[1])];
  slide.addChart(
    pres.charts.SCATTER,
    [
      { name: 'Measured', values: actual },
      { name: 'Perfect Prediction', values: actual },
      { name: 'Woods', values: woods },
      { name: 'Irons', values: irons },
    ],
    {
      x: 6.85,
      y: 1.75,
      w: 5.9,
      h: 3.55,
      lineSize: 0,
      lineDataSymbol: 'circle',
      lineDataSymbolSize: 4,
      chartColors: ['C9CFCB', GREEN, ORANGE],
      valAxisMinVal: 100,
      valAxisMaxVal: 240,
      valAxisMajorUnit: 20,
      catAxisMinVal: 100,
      catAxisMaxVal: 240,
      catAxisMajorUnit: 20,
      showValAxisTitle: true,
      valAxisTitle: 'Predicted Carry',
      showCatAxisTitle: true,
      catAxisTitle: 'Measured Carry (Launch Monitor)',
      valAxisTitleFontSize: 11,
      catAxisTitleFontSize: 11,
      valAxisTitleColor: MUTED,
      catAxisTitleColor: MUTED,
      showLegend: true,
      legendPos: 'b',
      showTitle: true,
      title: `DTL, XGBoost, Leave-One-Golfer-Out (Dataset Carry Units)`,
      ...chartText,
    },
  );
  const faceonBest = row('FACEON', 'Random Forest');
  const dtlBest = row('DTL', 'XGBoost');
  const header = (value) => ({
    text: value,
    options: { bold: true, color: WHITE, fill: { color: GREEN }, fontSize: 12, align: 'center' },
  });
  const cell = (value, bold) => ({ text: value, options: { fontSize: 12, align: 'center', bold } });
  slide.addTable(
    [
      [
        header('View'),
        header('Global Mean'),
        header('Club Mean'),
        header('Best Model'),
        header('Best R²'),
      ],
      [
        cell('Face-On'),
        cell(fixed(row('FACEON', 'Mean Baseline')['MAE (Carry Units)'], 1)),
        cell(fixed(row('FACEON', 'Club Mean Baseline')['MAE (Carry Units)'], 1), true),
        cell(`${fixed(faceonBest['MAE (Carry Units)'], 1)} (RF)`),
        cell(fixed(faceonBest.R2, 2)),
      ],
      [
        cell('DTL'),
        cell(fixed(row('DTL', 'Mean Baseline')['MAE (Carry Units)'], 1)),
        cell(fixed(row('DTL', 'Club Mean Baseline')['MAE (Carry Units)'], 1)),
        cell(`${fixed(dtlBest['MAE (Carry Units)'], 1)} (XGB)`, true),
        cell(fixed(dtlBest.R2, 2)),
      ],
    ],
    {
      x: 6.95,
      y: 5.4,
      w: 5.75,
      colW: [1.0, 1.15, 1.1, 1.4, 1.1],
      rowH: 0.36,
      fontFace: FONT,
      color: INK,
      border: { type: 'solid', color: LINE, pt: 0.75 },
      valign: 'middle',
    },
  );
  text(
    slide,
    'MAE in dataset carry units (yards or meters; undocumented). Linear regression omitted: it diverges on unseen face-on golfers.',
    {
      x: 6.95,
      y: 6.52,
      w: 5.75,
      h: 0.4,
      fontSize: 10,
      color: MUTED,
    },
  );
  slide.addNotes(formatNotes(notes[5]));
}

// Slide 7: Ablation and limitations.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Ablation Study And Limitations');
  const order = [
    'All Pose + Club',
    'Upper Body + Club',
    'Lower Body + Club',
    'MediaPipe-Reproducible Angles + Club',
    'Club Only',
    'All Pose (No Club)',
  ];
  const labels = [
    'All Pose + Club',
    'Upper Body + Club',
    'Lower Body + Club',
    'Reproducible Angles + Club',
    'Club Only',
    'All Pose, No Club',
  ];
  const lookup = (name, view) =>
    data.ablationBest.find((entry) => entry['Feature Set'] === name)[view];
  slide.addChart(
    pres.charts.BAR,
    [
      { name: 'Face-On', labels, values: order.map((name) => lookup(name, 'FACEON')) },
      { name: 'DTL', labels, values: order.map((name) => lookup(name, 'DTL')) },
    ],
    {
      x: 0.5,
      y: 1.3,
      w: 6.4,
      h: 3.75,
      barDir: 'bar',
      barGrouping: 'clustered',
      barGapWidthPct: 55,
      chartColors: [GREEN, SAGE],
      catAxisOrientation: 'maxMin',
      valAxisMinVal: 0,
      valAxisMaxVal: 30,
      valAxisMajorUnit: 5,
      showValue: true,
      dataLabelPosition: 'outEnd',
      dataLabelFormatCode: '0.0',
      showLegend: true,
      legendPos: 'b',
      showTitle: true,
      title: 'Carry MAE By Feature Set (Best Model, Lower Is Better)',
      ...chartText,
    },
  );
  text(
    slide,
    'Club identity dominates held-out permutation importance. Top pose features: stance ratio and hip shift (face-on); shoulder and spine angle (DTL).',
    { x: 0.6, y: 5.1, w: 6.2, h: 0.5, fontSize: 12, color: MUTED, valign: 'top' },
  );
  const summary = data.eventSummary;
  const leak = data.leakage.find(
    (entry) => entry.View === 'FACEON' && entry.Split.startsWith('Random'),
  );
  const logo = row('FACEON', 'XGBoost');
  const minis = [
    [
      'Smoothing Ablation (Events)',
      `PCE ${fixed(summary.smoothedMean, 3)} ± ${fixed(summary.smoothedStd, 3)} smoothed vs ${fixed(summary.rawMean, 3)} ± ${fixed(summary.rawStd, 3)} raw: no meaningful gain`,
    ],
    [
      'Golfer Leakage (Carry)',
      `Random shot splits report ${fixed(leak['MAE (Carry Units)'], 1)} MAE vs ${fixed(logo['MAE (Carry Units)'], 1)} with golfers held out`,
    ],
  ];
  minis.forEach(([heading, body], index) => {
    const x = 0.6 + index * 3.15;
    card(slide, x, 5.65, 3.0, 1.25, MIST, heading);
    text(slide, heading, {
      x: x + 0.18,
      y: 5.73,
      w: 2.65,
      h: 0.3,
      fontSize: 13,
      bold: true,
      color: GREEN,
    });
    text(slide, body, {
      x: x + 0.18,
      y: 6.05,
      w: 2.65,
      h: 0.8,
      fontSize: 12,
      color: INK,
      valign: 'top',
    });
  });

  text(slide, 'Limitations', {
    x: 7.3,
    y: 1.3,
    w: 5.4,
    h: 0.4,
    fontSize: 18,
    bold: true,
    color: ORANGE,
  });
  const gate = data.productGate;
  const compat = data.compatibility;
  const limits = [
    [
      'Feature Mismatch',
      `CaddieSet uses HRNet joints and unpublished equations; only ${compat.FACEON.featuresPassingLooseScreen} of ${compat.FACEON.featuresCompared} face-on and ${compat.DTL.featuresPassingLooseScreen} of ${compat.DTL.featuresCompared} DTL MediaPipe angles match`,
    ],
    [
      'Camera Angle',
      `Down-the-line hides far-side joints: ${fixed(gate['down-the-line'].passing * 100, 1)}% of DTL clips pass the app's visibility rule vs ${percent(gate['face-on'].passing)} face-on`,
    ],
    [
      'Data And Generalization',
      'Only 8 CaddieSet golfers, with undocumented carry units (yards or meters); GolfDB is mostly professional footage at about 30 FPS',
    ],
    [
      'Deviation From Proposal',
      'Carry stays disabled in the app; we added a learned pose-based event detector instead',
    ],
  ];
  limits.forEach(([heading, body], index) => {
    const y = 1.85 + index * 1.25;
    text(slide, heading, { x: 7.3, y, w: 5.4, h: 0.3, fontSize: 14, bold: true, color: INK });
    text(slide, body, {
      x: 7.3,
      y: y + 0.32,
      w: 5.4,
      h: 0.85,
      fontSize: 13,
      color: MUTED,
      valign: 'top',
    });
  });
  slide.addNotes(formatNotes(notes[6]));
}

// Slide 8: Demo and conclusion.
{
  const slide = pres.addSlide({ masterName: 'CONTENT' });
  addTitle(slide, 'Demo And Conclusion');
  slide.addImage({
    path: path.join(assets, 'crop-faceon-playback.png'),
    x: 0.6,
    y: 1.3,
    w: 3.73,
    h: 4.95,
    altText: 'SwingSight playback with MediaPipe skeleton overlay and heuristic phase times',
  });
  card(slide, 4.53, 1.3, 2.27, 4.95, MIST, 'App Output Card');
  text(slide, 'App Output', {
    x: 4.73,
    y: 1.45,
    w: 1.9,
    h: 0.35,
    fontSize: 15,
    bold: true,
    color: GREEN,
  });
  const measured = appResult.measurements;
  const outputs = [
    ['Phases Found', `${appResult.phases.length} of 6`],
    ['Tempo', `${fixed(measured.tempo, 1)} : 1`],
    ['Backswing', `${fixed(measured.backswingSeconds, 2)} s`],
    ['Downswing', `${fixed(measured.downswingSeconds, 2)} s`],
    ['Pose Coverage', percent(appResult.coverage)],
    ['Carry', 'Abstains'],
  ];
  outputs.forEach(([label, value], index) => {
    const y = 1.92 + index * 0.7;
    text(slide, label, { x: 4.73, y, w: 1.9, h: 0.28, fontSize: 12, color: MUTED });
    let valueColor = INK;
    if (label === 'Carry') {
      valueColor = ORANGE;
    }
    text(slide, value, {
      x: 4.73,
      y: y + 0.27,
      w: 1.9,
      h: 0.36,
      fontSize: 17,
      bold: true,
      color: valueColor,
    });
  });
  text(
    slide,
    `SwingSight on a GolfDB face-on clip (${appResult.club.toLowerCase()}, slow motion: tempo is not real time)`,
    { x: 0.6, y: 6.35, w: 6.2, h: 0.5, fontSize: 11, color: MUTED, valign: 'top' },
  );
  const summary = data.eventSummary;
  const dtlBest = row('DTL', 'XGBoost');
  const dtlClub = row('DTL', 'Club Mean Baseline');
  text(slide, 'Main Findings', {
    x: 7.15,
    y: 1.3,
    w: 5.55,
    h: 0.4,
    fontSize: 18,
    bold: true,
    color: GREEN,
  });
  text(
    slide,
    bullets(
      [
        `Pose sequences locate swing events better than RGB SwingNet (PCE ${fixed(summary.oursPce, 3)} vs ${fixed(summary.swingnetPce, 3)}), also for unseen golfers (${fixed(summary.playerHeldOutMin, 3)} to ${fixed(summary.playerHeldOutMax, 3)})`,
        `With golfers held out, pose features barely beat a per-club average (DTL MAE ${fixed(dtlBest['MAE (Carry Units)'], 1)} vs ${fixed(dtlClub['MAE (Carry Units)'], 1)})`,
        'Published CaddieSet features do not transfer to MediaPipe, so the app correctly abstains from carry',
      ],
      14,
    ),
    { x: 7.15, y: 1.75, w: 5.55, h: 2.35, valign: 'top' },
  );
  text(slide, 'Future Work', {
    x: 7.15,
    y: 4.15,
    w: 5.55,
    h: 0.4,
    fontSize: 18,
    bold: true,
    color: ORANGE,
  });
  text(
    slide,
    bullets(
      [
        'Collect paired smartphone video and launch-monitor carry',
        "Replace the app's wrist heuristic with a learned detector trained on commercially usable data",
        'View-aware features and ball tracking for down-the-line footage',
      ],
      14,
    ),
    { x: 7.15, y: 4.6, w: 5.55, h: 1.55, valign: 'top' },
  );
  card(slide, 7.15, 6.2, 5.55, 0.62, MIST, 'Repository Link');
  text(
    slide,
    [
      { text: 'Code: ', options: { bold: true, color: GREEN } },
      {
        text: 'github.com/bryansbtian/swingsight',
        options: { hyperlink: { url: 'https://github.com/bryansbtian/swingsight' }, color: GREEN },
      },
    ],
    { x: 7.35, y: 6.2, w: 5.2, h: 0.62, fontSize: 15, valign: 'middle' },
  );
  slide.addNotes(formatNotes(notes[7]));
}

const output = path.join(root, 'SwingSight.pptx');
await pres.writeFile({ fileName: output });
writeSpeakerNotes();
console.log(`Wrote ${output}`);
