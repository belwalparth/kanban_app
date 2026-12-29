// Externalize Next's inline hydration scripts so the export supports script-src 'self'.
import { globSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

mkdirSync('out/_next/static/inline', { recursive: true });
for (const file of globSync('out/**/*.html')) {
  const html = readFileSync(file, 'utf8').replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (tag, attributes, script) => {
    if (/\bsrc\s*=/i.test(attributes) || !script.trim() || /\btype\s*=/i.test(attributes)) return tag;
    const hash = createHash('sha256').update(script).digest('hex');
    writeFileSync(`out/_next/static/inline/${hash}.js`, script);
    return `<script${attributes} src="/_next/static/inline/${hash}.js"></script>`;
  });
  writeFileSync(file, html);
}
