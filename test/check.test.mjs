// Runs alloy-check the way people do, on a few files in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/check.mjs', import.meta.url));

function check(files, ...args) {
  const dir = mkdtempSync(join(tmpdir(), 'alloy-check-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const run = spawnSync(process.execPath, [cli, dir, ...args], { encoding: 'utf8', cwd: dir });
  const unknown = [...run.stdout.matchAll(/:\d+ {2}\.(\S+)/g)].map((m) => m[1]);
  return { code: run.status, unknown, stdout: run.stdout, dir };
}

test('kit classes pass, a made-up one fails with its file and line', () => {
  const ok = check({ 'a.html': '<div class="flex padding-16">x</div>' });
  assert.equal(ok.code, 0, ok.stdout);

  const bad = check({ 'a.html': '<p>x</p>\n<div class="flex padding-16 button-cart">x</div>' });
  assert.equal(bad.code, 1);
  assert.deepEqual(bad.unknown, ['button-cart']);
  assert.match(bad.stdout, /a\.html:2 {2}\.button-cart/);
});

test('JSX className gets checked', () => {
  assert.deepEqual(check({ 'a.jsx': 'const A = () => <div className="flex not-a-kit-class" />;' }).unknown, ['not-a-kit-class']);
});

test(':class and x-bind:class are skipped', () => {
  const vue = `<template>
  <div :class="{ hidden: !open }" class="flex">a</div>
  <div v-bind:class="[size, 'padding-8']">b</div>
  <div x-bind:class="open ? 'block' : 'hidden'">c</div>
  <div class:hidden={!open} class="flex">d</div>
</template>`;
  const result = check({ 'a.vue': vue });
  assert.deepEqual(result.unknown, []);
  assert.equal(result.code, 0, result.stdout);
});

test('a plain class next to :class still gets checked', () => {
  assert.deepEqual(check({ 'a.vue': '<div :class="{ hidden: !open }" class="flex made-up">a</div>' }).unknown, ['made-up']);
});

test('.5rem, photo.png and strings in a stylesheet are not classes', () => {
  const css = `/* .from-a-comment */
.real-class { margin: .5rem; background: url(images/photo.png); }
.other::after { content: ".from-a-string"; }`;
  const html = '<div class="real-class png 5rem from-a-comment from-a-string">x</div>';
  const result = check({ 'a.html': html, 'own.css': css }, '--css', 'own.css');
  assert.deepEqual(result.unknown.sort(), ['5rem', 'from-a-comment', 'from-a-string', 'png']);
});

test('escaped names like .w-1\\/2 still match', () => {
  const result = check({ 'a.html': '<div class="w-1/2 md:flex">x</div>', 'own.css': '.w-1\\/2 { width: 50% } .md\\:flex { display: flex }' }, '--css', 'own.css');
  assert.deepEqual(result.unknown, []);
});

test('a kit class on the wrong element is flagged; components are skipped', () => {
  const run = check({ 'a.html': '<div class="field">x</div>\n<input class="field">\n<div class="tab">t</div>\n<button class="a">Undo</button>' });
  assert.equal(run.code, 1);
  assert.match(run.stdout, /a\.html:1 {2}\.field on <div>: it works on <input>, <select> or <textarea>/);
  assert.match(run.stdout, /a\.html:3 {2}\.tab on <div>: it works on <label> or <span>/);
  assert.doesNotMatch(run.stdout, /:2 |:4 /);
  const vue = check({ 'a.vue': '<template><router-link class="a" to="/">x</router-link><MyField class="field" /></template>' });
  assert.equal(vue.code, 0, vue.stdout);
});

test('--allow class@element accepts a kit class on that element on purpose', () => {
  const page = { 'a.html': '<button class="field">Not set</button>\n<div class="field">x</div>' };
  const one = check(page, '--allow', 'field@button');
  assert.equal(one.code, 1);
  assert.doesNotMatch(one.stdout, /a\.html:1 /);
  assert.match(one.stdout, /a\.html:2 {2}\.field on <div>/);
  assert.equal(check(page, '--allow', 'field@button,field@div').code, 0);
});
