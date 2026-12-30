import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { safeHttpUrl } from '../lib/format.js';
import { useI18n } from '../lib/i18n.js';
import { IconCheck, IconCopy } from './Icons.js';

type Block =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'blockquote'; text: string }
  | { type: 'hr' };

type RawHeadingBlock = { type: 'heading'; depth: number; text: string };
type RawBlock = Exclude<Block, { type: 'heading' }> | RawHeadingBlock;

const LANG_LABELS: Record<string, string> = {
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  sql: 'SQL',
  python: 'Python',
  py: 'Python',
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  css: 'CSS',
  html: 'HTML',
  json: 'JSON',
  dockerfile: 'Dockerfile',
  yaml: 'YAML',
  text: 'Plain text',
};

const JS_KEYWORDS = new Set([
  'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'declare',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from',
  'function', 'get', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'keyof', 'let',
  'namespace', 'new', 'null', 'of', 'private', 'protected', 'public', 'readonly', 'return', 'satisfies',
  'set', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined',
  'var', 'void', 'while', 'yield',
]);

const SQL_KEYWORDS = new Set([
  'all', 'alter', 'and', 'as', 'asc', 'between', 'by', 'case', 'cast', 'coalesce', 'count', 'create',
  'delete', 'desc', 'distinct', 'drop', 'else', 'end', 'exists', 'from', 'full', 'group', 'having', 'in',
  'index', 'inner', 'insert', 'into', 'is', 'join', 'left', 'like', 'limit', 'not', 'null', 'offset', 'on',
  'or', 'order', 'outer', 'over', 'partition', 'primary', 'returning', 'right', 'select', 'set', 'sum',
  'table', 'then', 'union', 'update', 'values', 'when', 'where', 'with',
]);

const PY_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else',
  'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'None',
  'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield',
]);

const BASH_KEYWORDS = new Set([
  'case', 'cd', 'do', 'done', 'echo', 'elif', 'else', 'esac', 'exit', 'export', 'fi', 'for', 'function',
  'if', 'in', 'local', 'return', 'set', 'then', 'until', 'while',
]);

interface Token {
  type: '' | 'kw' | 'str' | 'com' | 'num' | 'fn' | 'prop' | 'punc';
  value: string;
}

function classifyWord(word: string, keywords: Set<string>, source: string, start: number, end: number, fnAfterDef: boolean): Token['type'] {
  if (keywords.has(fnAfterDef ? word : word.toLowerCase()) || keywords.has(word)) return 'kw';
  let next = end;
  while (next < source.length && (source[next] === ' ' || source[next] === '\t')) next += 1;
  if (source[next] === '(') return 'fn';
  let prev = start - 1;
  while (prev >= 0 && (source[prev] === ' ' || source[prev] === '\t')) prev -= 1;
  if (source[prev] === '.') return 'prop';
  return '';
}

function scan(source: string, pattern: RegExp, kind: 'js' | 'sql' | 'py' | 'bash' | 'json'): Token[] | null {
  const tokens: Token[] = [];
  let match: RegExpExecArray | null;
  pattern.lastIndex = 0;
  let last = 0;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > last) tokens.push({ type: '', value: source.slice(last, match.index) });
    const value = match[0];
    const start = match.index;
    const end = start + value.length;
    if (match[1] !== undefined) {
      tokens.push({ type: 'com', value });
    } else if (match[2] !== undefined) {
      const isJsonKey = kind === 'json' && /^\s*:/.test(source.slice(end));
      tokens.push({ type: isJsonKey ? 'prop' : 'str', value });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'num', value });
    } else if (match[4] !== undefined) {
      if (kind === 'js') {
        tokens.push({ type: classifyWord(value, JS_KEYWORDS, source, start, end, false), value });
      } else if (kind === 'sql') {
        tokens.push({ type: classifyWord(value, SQL_KEYWORDS, source, start, end, false), value });
      } else if (kind === 'py') {
        const before = source.slice(Math.max(0, start - 8), start);
        tokens.push({ type: classifyWord(value, PY_KEYWORDS, source, start, end, /\bdef\s+$/.test(before)), value });
      } else if (kind === 'bash') {
        tokens.push({ type: classifyWord(value, BASH_KEYWORDS, source, start, end, false), value });
      } else {
        tokens.push({ type: ['true', 'false', 'null'].includes(value) ? 'kw' : '', value });
      }
    } else if (match[5] !== undefined) {
      tokens.push({ type: kind === 'bash' ? 'prop' : 'punc', value });
    } else {
      tokens.push({ type: '', value });
    }
    last = end;
  }
  if (last < source.length) tokens.push({ type: '', value: source.slice(last) });
  return tokens;
}

function tokenize(code: string, rawLang: string): Token[] | null {
  const lang = rawLang.toLowerCase();
  if (['ts', 'tsx', 'typescript', 'js', 'jsx', 'javascript'].includes(lang)) {
    return scan(
      code,
      /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_$][\w$]*)|([{}()[\];,.:?<>+\-*/%=!&|^~]+)/g,
      'js',
    );
  }
  if (lang === 'sql') {
    return scan(
      code,
      /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w]*)|([{}()[\];,.:?<>+\-*/%=!&|^~]+)/g,
      'sql',
    );
  }
  if (lang === 'py' || lang === 'python') {
    return scan(
      code,
      /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w]*)|([{}()[\];,.:?<>+\-*/%=!&|^~]+)/g,
      'py',
    );
  }
  if (lang === 'bash' || lang === 'sh' || lang === 'shell') {
    return scan(
      code,
      /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w-]*)|(\$[A-Za-z_][\w]*|\$\{[^}]+\}|[{}()[\];,.:?<>+\-*/%=!&|^~]+)/g,
      'bash',
    );
  }
  if (lang === 'json') {
    return scan(
      code,
      /(\/\/[^\n]*)|("(?:\\.|[^"\\\n])*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(true|false|null)|([{}[\],:]+)/g,
      'json',
    );
  }
  return null;
}

function renderCode(code: string, lang: string): ReactNode {
  const tokens = tokenize(code, lang);
  if (!tokens) return code;
  return tokens.map((token, index) =>
    token.type ? (
      <span key={index} className={`tok-${token.type}`}>
        {token.value}
      </span>
    ) : (
      token.value
    ),
  );
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: RawBlock[] = [];
  let paragraph: string[] = [];
  let i = 0;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraph.join('\n').trim() });
      paragraph = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(/^\s*```\s*([\w#+.-]*)\s*$/);
    if (fence) {
      flushParagraph();
      const lang = fence[1] || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    if (/^\s*$/.test(line)) {
      flushParagraph();
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      blocks.push({ type: 'heading', depth: heading[1].length, text: heading[2].trim() });
      i += 1;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph();
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (i < lines.length) {
        const match = lines[i].match(/^\s*[-*+]\s+(.*)$/);
        if (!match) break;
        items.push(match[1]);
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (i < lines.length) {
        const match = lines[i].match(/^\s*\d+[.)]\s+(.*)$/);
        if (!match) break;
        items.push(match[1]);
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushParagraph();
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const match = lines[i].match(/^>\s?(.*)$/);
        if (!match) break;
        quoteLines.push(match[1]);
        i += 1;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join('\n') });
      continue;
    }

    paragraph.push(line.trim());
    i += 1;
  }

  flushParagraph();
  // Headings are relative to the page's single h1 (the chat session title): map the
  // distinct Markdown depths present in this message to consecutive h2/h3/h4 levels so
  // models that start at "###" never produce an h1 → h4 skip.
  const depths = [...new Set(
    blocks.filter((block): block is RawHeadingBlock => block.type === 'heading').map((block) => block.depth),
  )].sort((a, b) => a - b);
  const levelByDepth = new Map<number, 2 | 3 | 4>();
  depths.forEach((depth, index) => levelByDepth.set(depth, Math.min(4, 2 + index) as 2 | 3 | 4));
  return blocks.map((block): Block => {
    if (block.type !== 'heading') return block;
    return { type: 'heading', level: levelByDepth.get(block.depth) ?? 2, text: block.text };
  });
}

function renderInline(text: string, keyPrefix = 'in'): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]\n]+\]\([^)\s]+\))/g;
  let lastIndex = 0;
  let tokenIndex = 0;
  let match: RegExpExecArray | null;

  const pushPlain = (chunk: string) => {
    const parts = chunk.split('\n');
    parts.forEach((part, index) => {
      if (index > 0) nodes.push(<br key={`${keyPrefix}-br-${tokenIndex++}`} />);
      if (part) nodes.push(part);
    });
  };

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) pushPlain(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${tokenIndex++}`;
    if (token.startsWith('`')) {
      nodes.push(
        <code className="md-inline-code" key={key}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link ? safeHttpUrl(link[2]) : null;
      if (link && href) {
        nodes.push(
          <a key={key} href={href} target="_blank" rel="noopener noreferrer">
            {link[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) pushPlain(text.slice(lastIndex));
  return nodes;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(code);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const label = LANG_LABELS[lang.toLowerCase()] ?? lang;
  const highlighted = useMemo(() => renderCode(code, lang), [code, lang]);
  return (
    <div className="code-block" data-language={lang}>
      <div className="code-block-head">
        <span className="code-lang">
          <span className="code-lang-dot" />
          {label}
        </span>
        <button
          type="button"
          className={`code-copy-btn${copied ? ' is-copied' : ''}`}
          onClick={handleCopy}
          aria-label={copied ? t('Code copied', '已复制代码') : t('Copy code', '复制代码')}
        >
          {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
          <span aria-live="polite">{copied ? t('Copied', '已复制') : t('Copy', '复制')}</span>
        </button>
      </div>
      <pre className="code-pre">
        <code>{highlighted}</code>
      </pre>
    </div>
  );
}

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  const blocks = useMemo(() => parseBlocks(content), [content]);

  return (
    <div className="markdown">
      {blocks.map((block, index) => {
        const key = `block-${index}`;
        if (block.type === 'code') return <CodeBlock key={key} lang={block.lang} code={block.code} />;
        if (block.type === 'heading') {
          if (block.level === 2) return <h2 key={key}>{renderInline(block.text, key)}</h2>;
          if (block.level === 3) return <h3 key={key}>{renderInline(block.text, key)}</h3>;
          return <h4 key={key}>{renderInline(block.text, key)}</h4>;
        }
        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag key={key} className={block.ordered ? 'md-list md-ol' : 'md-list md-ul'}>
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
              ))}
            </ListTag>
          );
        }
        if (block.type === 'blockquote') {
          return <blockquote key={key}>{renderInline(block.text, key)}</blockquote>;
        }
        if (block.type === 'hr') return <hr key={key} />;
        return <p key={key}>{renderInline(block.text, key)}</p>;
      })}
    </div>
  );
});
