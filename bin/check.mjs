#!/usr/bin/env node
// alloy-check: lists every class in your markup that Alloy CSS doesn't
// define, so a made-up class (an AI's or your own typo) can't slip through.
//
//   npx alloy-check [paths...] [--css your.css ...] [--allow name,name]
//
// Paths are files or folders (default: the current folder). --css adds the
// classes your own stylesheets define. --allow names classes to skip, such as
// an icon font's. A class written with template syntax (class="{{ x }}",
// <%= %>, {% %}) is skipped, since only the server knows what it becomes.
// It also flags a kit class on an element it doesn't work on (.field on a
// <div>, .tab off a <label>). Exits 1 when it finds either. To keep one on
// purpose, allow the pair: --allow field@button accepts .field on a <button>.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKUP = new Set(['.html', '.htm', '.erb', '.php', '.twig', '.jinja', '.j2', '.njk', '.hbs', '.liquid', '.vue', '.svelte', '.jsx', '.tsx', '.astro', '.heex', '.templ']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.next']);

const args = process.argv.slice(2);
const paths = [];
const sheets = [join(dirname(fileURLToPath(import.meta.url)), '../dist/alloy.css')];
// Google's Material icon font, which the docs and example.html load for
// icons: its classes come from the font's own stylesheet, so they count as
// known. Without this, the kit's own example failed its first check.
const allowed = new Set(['material-icons', 'material-icons-outlined', 'material-icons-round', 'material-icons-sharp', 'material-icons-two-tone',
  'material-symbols-outlined', 'material-symbols-rounded', 'material-symbols-sharp']);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--css') sheets.push(args[++i]);
  else if (args[i] === '--allow') args[++i].split(',').forEach((name) => allowed.add(name.trim()));
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log('usage: alloy-check [paths...] [--css your.css ...] [--allow name,name,class@element]');
    process.exit(0);
  } else paths.push(args[i]);
}
if (!paths.length) paths.push('.');

// A class name starts with a letter, _ or -, so .5rem isn't one.
const CLASS = /\.(-?(?:[_a-zA-Z]|\\.)(?:\\.|[\w-])*)/g;
// Dots in comments, strings and url() aren't selectors (photo.png), so drop those first.
const NOT_SELECTORS = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|url\([^)]*\)/g;
const classesIn = (css) =>
  [...css.replace(NOT_SELECTORS, '').matchAll(CLASS)].map(([, name]) => name.replace(/\\(.)/g, '$1'));

const defined = new Set();
for (const sheet of sheets) {
  for (const name of classesIn(readFileSync(sheet, 'utf8'))) defined.add(name);
}

function* files(path) {
  if (statSync(path).isDirectory()) {
    for (const entry of readdirSync(path)) {
      if (!SKIP_DIRS.has(entry) && !entry.startsWith('.')) yield* files(join(path, entry));
    }
  } else if (MARKUP.has(extname(path)) || path.endsWith('.blade.php')) yield path;
}

// class="..." and className="...", in single or double quotes. Bound ones
// like :class or x-bind:class hold JS, not class names, so they're skipped.
const ATTR = /(?<=\s)class(?:Name)?\s*=\s*("([^"]*)"|'([^']*)')/g;
const TEMPLATE = /\{\{|\{%|<%|\$\{|@\{|\{#/;

// Kit classes that only work on certain elements: on anything else they
// silently do nothing (a .field <div> is not a field). A component tag
// (<router-link>, <MyButton>) is skipped: only it knows what it renders.
const BELONGS = {
  field: ['input', 'select', 'textarea'],
  // These hold a hidden input that takes the tap: on the <label>, or on a
  // <span> inside one.
  tab: ['label', 'span'],
  choice: ['label', 'span'],
  switch: ['label', 'span'],
  'check-stroke': ['label', 'span'], 'check-fill': ['label', 'span'], 'radio-stroke': ['label', 'span'], 'radio-fill': ['label', 'span'],
  dialog: ['dialog'],
  a: ['a', 'button'],
};
const list = (tags) => tags.map((t) => `<${t}>`).join(tags.length > 2 ? ', ' : ' or ').replace(/, ([^,]*)$/, ' or $1');

let unknown = 0;
let misplaced = 0;
for (const path of paths) {
  for (const file of files(path)) {
    const text = readFileSync(file, 'utf8');
    // A page's own <style> block counts as defined, for that page.
    const local = new Set();
    for (const [, css] of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      for (const name of classesIn(css)) local.add(name);
    }
    const seen = new Set();
    for (const match of text.matchAll(ATTR)) {
      const value = match[2] ?? match[3];
      if (TEMPLATE.test(value)) continue;
      const before = text.slice(0, match.index);
      const line = before.split('\n').length;
      const tag = (/<([a-zA-Z][\w.-]*)[^<]*$/.exec(before) || [])[1] || '';
      const component = tag.includes('-') || /[A-Z.]/.test(tag);
      for (const name of value.split(/\s+/).filter(Boolean)) {
        if (BELONGS[name] && tag && !component && !BELONGS[name].includes(tag.toLowerCase()) && !allowed.has(`${name}@${tag.toLowerCase()}`)) {
          console.log(`${file}:${line}  .${name} on <${tag.toLowerCase()}>: it works on ${list(BELONGS[name])} (or --allow ${name}@${tag.toLowerCase()} if it's on purpose)`);
          misplaced++;
        }
        if (defined.has(name) || local.has(name) || allowed.has(name) || seen.has(`${line} ${name}`)) continue;
        seen.add(`${line} ${name}`);
        console.log(`${file}:${line}  .${name}`);
        unknown++;
      }
    }
  }
}

if (unknown) console.log(`\n${unknown} class${unknown === 1 ? '' : 'es'} Alloy CSS doesn't define. Use a kit class instead (see alloyhtml.com/docs), or pass --css for your own stylesheet.`);
if (misplaced) console.log(`${unknown ? '' : '\n'}${misplaced} class${misplaced === 1 ? '' : 'es'} on an element it doesn't work on.`);
if (unknown || misplaced) process.exit(1);
console.log('Every class is defined and on an element it works on.');
