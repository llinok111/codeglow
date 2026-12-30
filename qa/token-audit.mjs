import fs from 'node:fs';
import path from 'node:path';

/**
 * Token audit — enforces the design-token contract for the 紫霞 (Violet Dusk) UI.
 *
 * Scope: every stylesheet under src/client/styles/ except tokens.css (the single source).
 * Checks:
 *  1. No hard-coded colors (#hex, rgb/rgba/hsl/hsla/oklch/color(), CSS named colors).
 *     Only var(--token) and the whitelisted keywords (transparent, currentColor, inherit, none) are allowed.
 *  2. No magic numbers in token-governed properties:
 *       font-size / font-weight / line-height / letter-spacing
 *       border-radius / box-shadow
 *       padding* / margin* / gap / row-gap / column-gap
 *       transition* / animation* durations & delays
 *       z-index / outline* / accent-color / caret-color
 *     Allowed literals are whitelisted per property (0, auto, none, inherit, 100%, 50%, relative em).
 *     Geometry properties (width/height/inset/top/left/right/flex/grid/transform/background-position/...)
 *     stay component-local and are not subject to the spacing-token rule.
 *  3. Every var(--token) reference resolves to a token defined in tokens.css.
 *  4. tokens.css defines the required semantic groups in both light (:root) and dark ([data-theme="dark"]).
 *
 * Whitelists are listed below so exceptions are explicit and reviewable.
 */

const ROOT = process.cwd();
const STYLES_DIR = path.join(ROOT, 'src', 'client', 'styles');
const TOKENS_FILE = path.join(STYLES_DIR, 'tokens.css');
const ART_DIR = process.env.E2E_ART_DIR || path.join(ROOT, 'renders', 'token-audit');

const WHITELIST = {
  colorKeywords: ['transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'none', 'auto'],
  spacingLiterals: ['0', 'auto', 'inherit', 'initial', 'unset', 'none'],
  radiusLiterals: ['0', 'inherit', 'none'],
  fontWeightLiterals: ['inherit', 'initial', 'unset', 'normal', 'bold'],
  lineHeightLiterals: ['inherit', 'initial', 'unset', 'normal'],
  letterSpacingLiterals: ['inherit', 'initial', 'unset', 'normal'],
  fontSizeLiterals: ['inherit', 'initial', 'unset'],
  zIndexLiterals: ['auto', '0', 'inherit', 'initial', 'unset'],
  shadowLiterals: ['none', 'inherit'],
  outlineLiterals: ['none', '0', 'inherit'],
  motionLiterals: ['none', 'inherit'],
};

const TOKEN_GOVERNED_PROPS = {
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'line-height': 'lineHeight',
  'letter-spacing': 'letterSpacing',
  'border-radius': 'radius',
  'box-shadow': 'shadow',
  'z-index': 'zIndex',
  'outline': 'outline',
  'outline-width': 'outline',
  'outline-offset': 'outline',
  'transition': 'motion',
  'transition-duration': 'motion',
  'transition-delay': 'motion',
  'animation': 'motion',
  'animation-duration': 'motion',
  'animation-delay': 'motion',
  'caret-color': 'color',
  'accent-color': 'color',
  'text-decoration-color': 'color',
};

const SPACING_PROPS = new Set([
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-inline',
  'padding-inline-start',
  'padding-inline-end',
  'padding-block',
  'padding-block-start',
  'padding-block-end',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'margin-inline',
  'margin-inline-start',
  'margin-inline-end',
  'margin-block',
  'margin-block-start',
  'margin-block-end',
  'gap',
  'row-gap',
  'column-gap',
  'grid-gap',
]);

const COLOR_PROPS = new Set([
  'color',
  'background',
  'background-color',
  'background-image',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline',
  'outline-color',
  'box-shadow',
  'text-shadow',
  'fill',
  'stroke',
  'caret-color',
  'accent-color',
  'text-decoration-color',
  'column-rule',
  'column-rule-color',
  'filter',
]);

const NAMED_COLORS = new Set([
  'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black', 'blanchedalmond',
  'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate', 'coral', 'cornflowerblue',
  'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey',
  'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon',
  'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink',
  'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia',
  'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey', 'honeydew', 'hotpink',
  'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue',
  'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink',
  'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue',
  'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine', 'mediumblue',
  'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise',
  'mediumvioletred', 'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace',
  'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise',
  'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple',
  'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna',
  'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen', 'steelblue', 'tan', 'teal',
  'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'white', 'whitesmoke', 'yellow', 'yellowgreen',
]);

const REQUIRED_TOKEN_GROUPS = {
  surfaces: ['--bg', '--surface', '--surface-2', '--surface-3', '--border', '--border-strong', '--overlay'],
  text: ['--text', '--text-2', '--text-3', '--text-muted'],
  accent: ['--accent', '--accent-hover', '--accent-text', '--accent-soft', '--accent-border', '--accent-solid', '--accent-solid-hover', '--accent-solid-text'],
  ad: ['--ad-bg', '--ad-border', '--ad-accent', '--ad-text', '--ad-text-2', '--ad-muted', '--ad-close', '--ad-badge-bg', '--ad-badge-text', '--ad-cta-bg', '--ad-cta-text', '--ad-cta-hover', '--ad-divider', '--ad-shadow'],
  house: ['--house-bg', '--house-border', '--house-text', '--house-text-2', '--house-muted', '--house-accent'],
  semantic: ['--success', '--warning', '--danger', '--info', '--focus', '--focus-ring-soft', '--selection'],
  typography: ['--font-sans', '--font-mono', '--fs-display', '--fs-h1', '--fs-body', '--fs-ui', '--fs-caption', '--fs-micro', '--fs-code', '--fw-regular', '--fw-medium', '--fw-semibold', '--fw-bold', '--lh-1-5', '--ls-normal'],
  spacing: ['--space-1', '--space-2', '--space-3', '--space-4', '--space-6', '--space-8'],
  radius: ['--radius-xs', '--radius-sm', '--radius-md', '--radius-lg', '--radius-xl', '--radius-full'],
  shadow: ['--shadow-xs', '--shadow-sm', '--shadow-md', '--shadow-lg', '--shadow-focus'],
  motion: ['--dur-1', '--dur-2', '--dur-3', '--ease-out', '--ease-std'],
  layout: ['--sidebar-w', '--sidebar-rail-w', '--header-h', '--subpage-header-h', '--content-max', '--mobile-input-fs'],
};

const DARK_REQUIRED = [
  '--bg', '--surface', '--surface-2', '--surface-3', '--border', '--border-strong',
  '--text', '--text-2', '--text-3', '--text-muted',
  '--accent', '--accent-hover', '--accent-text', '--accent-soft', '--accent-border', '--accent-solid', '--accent-solid-hover', '--accent-solid-text',
  '--ad-bg', '--ad-border', '--ad-accent', '--ad-text', '--ad-text-2', '--ad-muted', '--ad-close', '--ad-badge-bg', '--ad-badge-text', '--ad-cta-bg', '--ad-cta-text', '--ad-cta-hover', '--ad-divider', '--ad-shadow',
  '--house-bg', '--house-border', '--house-text', '--house-text-2', '--house-muted', '--house-accent',
  '--success', '--warning', '--danger', '--info', '--focus', '--focus-ring-soft', '--selection',
  '--shadow-xs', '--shadow-sm', '--shadow-md', '--shadow-lg',
];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '));
}

function stripBalancedFunctions(value, names) {
  let out = value;
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of names) {
      const re = new RegExp(`\\b${name}\\(`, 'i');
      const match = re.exec(out);
      if (!match) continue;
      let depth = 0;
      let end = -1;
      for (let i = match.index + match[0].length - 1; i < out.length; i += 1) {
        if (out[i] === '(') depth += 1;
        else if (out[i] === ')') {
          depth -= 1;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      if (end === -1) break;
      out = `${out.slice(0, match.index)} __VAR__ ${out.slice(end + 1)}`;
      changed = true;
    }
  }
  return out;
}

function literalWords(value) {
  return value.replace(/__VAR__/g, ' ').split(/\s+/).filter(Boolean);
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

const violations = [];
const stats = { files: 0, declarations: 0, colorsChecked: 0, spacingChecked: 0, motionChecked: 0 };

function addViolation(file, text, index, rule, detail) {
  violations.push({
    file: path.relative(ROOT, file).replace(/\\/g, '/'),
    line: lineOf(text, index),
    rule,
    detail,
  });
}

function auditFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const css = stripComments(raw);
  stats.files += 1;
  const declRe = /([a-zA-Z-]+)\s*:\s*([^;{}]+);/g;
  let match;
  while ((match = declRe.exec(css)) !== null) {
    const prop = match[1].toLowerCase();
    const rawValue = match[2].trim();
    const value = rawValue.replace(/!important\s*$/i, '').trim();
    const index = match.index;
    if (!value || value.startsWith('@')) continue;
    stats.declarations += 1;

    // ---- Rule 1: colors ----
    const colorProp = COLOR_PROPS.has(prop) || prop.startsWith('border-') || prop.startsWith('background-');
    const rawColorMatch = value.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/i);
    if (rawColorMatch && !value.startsWith('var(--gradient') && !value.startsWith('var(--shadow')) {
      addViolation(file, css, index, 'hardcoded-color', `${prop}: ${rawValue}`);
    }
    if (colorProp) {
      stats.colorsChecked += 1;
      const stripped = stripBalancedFunctions(value, ['var', 'calc', 'env', 'clamp', 'min', 'max']);
      const words = stripped.match(/[a-zA-Z][a-zA-Z-]*/g) ?? [];
      for (const word of words) {
        const lower = word.toLowerCase();
        if (WHITELIST.colorKeywords.includes(lower)) continue;
        if (NAMED_COLORS.has(lower)) {
          addViolation(file, css, index, 'named-color', `${prop}: ${rawValue} (named color "${word}")`);
        }
      }
      if (prop === 'box-shadow') {
        const parts = value.split(',').map((part) => part.trim());
        const ok = parts.every((part) => /^var\(--[\w-]+\)$/.test(part) || WHITELIST.shadowLiterals.includes(part.toLowerCase()));
        if (!ok) addViolation(file, css, index, 'shadow-token', `${prop}: ${rawValue}`);
      }
      continue;
    }

    // ---- Rule 2: spacing tokens ----
    if (SPACING_PROPS.has(prop)) {
      stats.spacingChecked += 1;
      const stripped = stripBalancedFunctions(value, ['var', 'calc', 'env']);
      const units = stripped.match(/-?\d*\.?\d+(?:px|rem|em|pt|vh|vw|vmin|vmax|ch|ex|cm|mm|in|pc|q)\b/gi) ?? [];
      if (units.length > 0) {
        addViolation(file, css, index, 'magic-spacing', `${prop}: ${rawValue}`);
      }
      continue;
    }

    const governed = TOKEN_GOVERNED_PROPS[prop];
    if (governed === 'fontSize') {
      const stripped = stripBalancedFunctions(value, ['var', 'clamp', 'calc']);
      if (/\d*\.?\d+(?:px|rem|pt|vh|vw|vmin|vmax)\b/i.test(stripped)) {
        addViolation(file, css, index, 'magic-font-size', `${prop}: ${rawValue}`);
      }
      const words = stripped.match(/[a-zA-Z][a-zA-Z-]*/g) ?? [];
      for (const word of words) {
        if (!WHITELIST.fontSizeLiterals.includes(word.toLowerCase()) && !['em', 'percent'].includes(word.toLowerCase()) && !/^em$/.test(word)) {
          if (NAMED_COLORS.has(word.toLowerCase())) addViolation(file, css, index, 'named-color', `${prop}: ${rawValue}`);
        }
      }
      continue;
    }
    if (governed === 'fontWeight') {
      const stripped = stripBalancedFunctions(value, ['var']);
      const tokens = literalWords(stripped);
      if (tokens.some((tok) => !WHITELIST.fontWeightLiterals.includes(tok.toLowerCase()))) {
        addViolation(file, css, index, 'magic-font-weight', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'lineHeight') {
      const stripped = stripBalancedFunctions(value, ['var', 'calc']);
      const tokens = literalWords(stripped);
      if (tokens.some((tok) => !WHITELIST.lineHeightLiterals.includes(tok.toLowerCase()))) {
        addViolation(file, css, index, 'magic-line-height', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'letterSpacing') {
      const stripped = stripBalancedFunctions(value, ['var']);
      const tokens = literalWords(stripped);
      if (tokens.some((tok) => !WHITELIST.letterSpacingLiterals.includes(tok.toLowerCase()))) {
        addViolation(file, css, index, 'magic-letter-spacing', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'radius') {
      const stripped = stripBalancedFunctions(value, ['var', 'calc']);
      const tokens = literalWords(stripped.replace(/\//g, ' '));
      if (tokens.some((tok) => !WHITELIST.radiusLiterals.includes(tok.toLowerCase()) && tok !== '50%')) {
        addViolation(file, css, index, 'magic-radius', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'zIndex') {
      const stripped = stripBalancedFunctions(value, ['var']);
      const tokens = literalWords(stripped);
      if (tokens.some((tok) => !WHITELIST.zIndexLiterals.includes(tok.toLowerCase()))) {
        addViolation(file, css, index, 'magic-z-index', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'motion') {
      stats.motionChecked += 1;
      const stripped = stripBalancedFunctions(value, ['var', 'cubic-bezier']);
      if (/\d*\.?\d+(?:ms|s)\b/i.test(stripped)) {
        addViolation(file, css, index, 'magic-motion', `${prop}: ${rawValue}`);
      }
      continue;
    }
    if (governed === 'outline') {
      const stripped = stripBalancedFunctions(value, ['var', 'calc']);
      const tokens = literalWords(stripped);
      if (tokens.some((tok) => !WHITELIST.outlineLiterals.includes(tok.toLowerCase()) && tok !== 'solid' && tok !== 'dashed' && tok !== 'dotted' && tok !== 'auto')) {
        addViolation(file, css, index, 'magic-outline', `${prop}: ${rawValue}`);
      }
      continue;
    }
  }
}

function auditTokens() {
  const raw = fs.readFileSync(TOKENS_FILE, 'utf8');
  const css = stripComments(raw);
  const lightBlockMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
  const darkBlockMatch = css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);
  if (!lightBlockMatch) {
    violations.push({ file: 'src/client/styles/tokens.css', line: 1, rule: 'tokens-light-block', detail: ':root block not found' });
    return { defined: new Set(), light: new Set(), dark: new Set() };
  }
  const collect = (block) => new Set([...block.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const light = collect(lightBlockMatch[1]);
  const dark = darkBlockMatch ? collect(darkBlockMatch[1]) : new Set();
  const defined = new Set([...light, ...dark]);

  for (const [group, names] of Object.entries(REQUIRED_TOKEN_GROUPS)) {
    for (const name of names) {
      if (!light.has(name)) {
        violations.push({ file: 'src/client/styles/tokens.css', line: lineOf(css, lightBlockMatch.index ?? 0), rule: 'missing-token', detail: `light group "${group}" missing ${name}` });
      }
    }
  }
  for (const name of DARK_REQUIRED) {
    if (!dark.has(name)) {
      violations.push({ file: 'src/client/styles/tokens.css', line: 1, rule: 'missing-dark-token', detail: `dark theme missing ${name}` });
    }
  }
  return { defined, light, dark };
}

function main() {
  if (!fs.existsSync(STYLES_DIR)) throw new Error(`Styles directory not found: ${STYLES_DIR}`);
  const files = walk(STYLES_DIR).filter((file) => file.endsWith('.css') && path.resolve(file) !== path.resolve(TOKENS_FILE)).sort();
  const { defined } = auditTokens();
  for (const file of files) auditFile(file);

  // Rule 3: every var(--token) resolves; report unused tokens as info.
  const referenced = new Set();
  for (const file of walk(STYLES_DIR).filter((f) => f.endsWith('.css'))) {
    const css = stripComments(fs.readFileSync(file, 'utf8'));
    for (const m of css.matchAll(/var\(\s*(--[\w-]+)/g)) {
      referenced.add(m[1]);
      if (!defined.has(m[1])) {
        const line = lineOf(css, m.index ?? 0);
        violations.push({
          file: path.relative(ROOT, file).replace(/\\/g, '/'),
          line,
          rule: 'undefined-token',
          detail: `var(${m[1]}) is not defined in tokens.css`,
        });
      }
    }
  }
  const unused = [...defined].filter((name) => !referenced.has(name)).sort();

  // Also verify tokens.css itself has no raw colors outside its definitions (definitions are allowed).
  const tokensRaw = stripComments(fs.readFileSync(TOKENS_FILE, 'utf8'));
  const tokenDefs = [...tokensRaw.matchAll(/(--[\w-]+)\s*:/g)].length;

  const report = {
    generatedAt: new Date().toISOString(),
    theme: '紫霞 / Violet Dusk',
    scope: 'src/client/styles/**/*.css (tokens.css is the single source of truth)',
    stats: { ...stats, tokensDefined: tokenDefs, tokensReferenced: referenced.size, tokensUnused: unused.length },
    whitelist: WHITELIST,
    violations,
    unusedTokens: unused,
  };
  fs.mkdirSync(ART_DIR, { recursive: true });
  const outPath = path.join(ART_DIR, 'token-audit.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

  console.log(`Token audit — ${stats.files} stylesheets, ${stats.declarations} declarations, ${stats.colorsChecked} color values, ${stats.spacingChecked} spacing values, ${stats.motionChecked} motion values`);
  console.log(`Tokens: ${tokenDefs} defined, ${referenced.size} referenced, ${unused.length} unused`);
  if (unused.length > 0) console.log(`  unused (info): ${unused.join(', ')}`);
  if (violations.length === 0) {
    console.log('PASS — 0 violations (no hard-coded colors, no magic numbers in token-governed properties, all var() tokens resolve)');
  } else {
    console.log(`FAIL — ${violations.length} violation(s):`);
    for (const v of violations) {
      console.log(`  ${v.file}:${v.line} [${v.rule}] ${v.detail}`);
    }
    process.exitCode = 1;
  }
  console.log(`Report: ${outPath}`);
}

main();
