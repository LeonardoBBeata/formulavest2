const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, '..', 'public');
const issues = [];

function collectHtml(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) collectHtml(fullPath, files);
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(fullPath);
  }
  return files;
}

function checkLocalAsset(htmlFile, rawUrl, kind) {
  if (!rawUrl || /^(?:[a-z]+:|\/\/|#)/i.test(rawUrl)) return;
  const pathname = decodeURIComponent(rawUrl.split(/[?#]/, 1)[0]);
  if (!pathname || pathname === '/') return;
  const relative = pathname.replace(/^\/+/, '');
  const target = path.resolve(publicDir, path.dirname(htmlFile.slice(publicDir.length + 1)), relative);
  if (!target.startsWith(`${publicDir}${path.sep}`) && target !== publicDir) {
    issues.push(`${htmlFile}: caminho local fora de public: ${rawUrl}`);
  } else if (!fs.existsSync(target)) {
    issues.push(`${htmlFile}: ${kind} não encontrado: ${rawUrl}`);
  }
}

for (const file of collectHtml(publicDir)) {
  const html = fs.readFileSync(file, 'utf8');
  const ids = [...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((match) => match[1]);
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) issues.push(`${file}: id duplicado: ${id}`);
    seen.add(id);
  }

  const assetPattern = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  for (const match of html.matchAll(assetPattern)) {
    checkLocalAsset(file, match[1], 'recurso/link');
  }
}

if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Interface conferida: ${collectHtml(publicDir).length} páginas HTML, sem IDs duplicados ou recursos locais ausentes.`);
}
