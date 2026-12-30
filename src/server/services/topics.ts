export interface TopicDefinition {
  key: string;
  label: string;
  keywords: string[];
}

export interface SensitiveCategory {
  key: string;
  keywords: string[];
}

export const MAX_CAMPAIGN_TOPICS = 5;
export const MAX_EXTRACTED_TOPICS = 5;

export const TOPICS: TopicDefinition[] = [
  {
    key: 'databases',
    label: 'Databases',
    keywords: [
      'sql', 'postgres', 'postgresql', 'mysql', 'sqlite', 'mongodb', 'redis', 'database', 'databases',
      'query', 'queries', 'join', 'indexing', 'schema', 'migration', 'migrations', 'orm', 'prisma', 'drizzle',
      'elasticsearch', '数据库', '查询语句', '索引', '建表', '迁移',
    ],
  },
  {
    key: 'frontend',
    label: 'Frontend',
    keywords: [
      'react', 'reactjs', 'vue', 'vuejs', 'angular', 'svelte', 'next.js', 'nuxt', 'css', 'html', 'dom',
      'tailwind', 'component', 'components', 'hooks', 'usestate', 'useeffect', 'usememo', 'browser',
      'frontend', 'front-end', 'javascript', 'typescript', 'jsx', 'tsx', 'vite', 'webpack', 'sass', 'scss',
      '前端', '组件', '样式', '页面',
    ],
  },
  {
    key: 'backend',
    label: 'Backend',
    keywords: [
      'node', 'node.js', 'nodejs', 'express', 'fastify', 'nestjs', 'django', 'flask', 'rails', 'spring',
      'server', 'servers', 'middleware', 'microservice', 'microservices', 'backend', 'back-end', 'grpc',
      'server-side', 'route handler', '后端', '服务端', '接口',
    ],
  },
  {
    key: 'cloud',
    label: 'Cloud',
    keywords: [
      'aws', 'azure', 'gcp', 'google cloud', 'cloud', 's3', 'lambda', 'ec2', 'serverless', 'vercel',
      'netlify', 'heroku', 'digitalocean', 'cloud run', 'rds', 'cloud hosting', '云服务器', '云计算',
      '云服务', '对象存储',
    ],
  },
  {
    key: 'devops',
    label: 'DevOps',
    keywords: [
      'docker', 'dockerfile', 'kubernetes', 'k8s', 'ci/cd', 'cicd', 'pipeline', 'pipelines', 'github actions',
      'gitlab ci', 'jenkins', 'terraform', 'ansible', 'deployment', 'deploy', 'deployments', 'nginx', 'linux',
      'ubuntu', 'helm', 'argocd', 'devops', 'infrastructure', 'infra', 'systemd', '部署', '运维', '容器', '镜像',
    ],
  },
  {
    key: 'api',
    label: 'API',
    keywords: [
      'api', 'apis', 'rest', 'restful', 'graphql', 'openapi', 'swagger', 'sdk', 'endpoint', 'endpoints',
      'rate limit', 'rate limiting', 'json', 'http client', 'postman', 'webhook', 'webhooks', 'grpc',
      '接口文档', '请求',
    ],
  },
  {
    key: 'security',
    label: 'Security',
    keywords: [
      'security', 'auth', 'authentication', 'authorization', 'oauth', 'oauth2', 'jwt', 'encryption', 'encrypt',
      'decrypt', 'xss', 'csrf', 'sql injection', 'injection', 'vulnerability', 'vulnerabilities', 'cve',
      'password', 'passwords', 'tls', 'ssl', 'https', 'zero trust', 'rbac', 'csp', 'cors', '安全', '鉴权',
      '认证', '授权', '加密', '漏洞', '密码',
    ],
  },
  {
    key: 'mobile',
    label: 'Mobile',
    keywords: [
      'ios', 'android', 'swift', 'swiftui', 'kotlin', 'react native', 'flutter', 'mobile app', 'mobile apps',
      'app store', 'play store', 'push notification', 'push notifications', '移动端', '手机', '小程序',
    ],
  },
  {
    key: 'ai-ml',
    label: 'AI & ML',
    keywords: [
      'ai', 'ml', 'machine learning', 'deep learning', 'llm', 'llms', 'gpt', 'openai', 'prompt', 'prompts',
      'embedding', 'embeddings', 'vector', 'rag', 'model', 'models', 'pytorch', 'tensorflow', 'neural',
      'neural network', 'transformer', 'transformers', 'agent', 'agents', 'langchain', 'fine-tune',
      'fine-tuning', 'inference', '人工智能', '机器学习', '深度学习', '大模型', '提示词', '模型',
    ],
  },
  {
    key: 'testing',
    label: 'Testing',
    keywords: [
      'test', 'tests', 'testing', 'unit test', 'unit tests', 'e2e', 'end-to-end', 'jest', 'vitest', 'playwright',
      'cypress', 'mock', 'mocking', 'coverage', 'tdd', 'qa', 'integration test', '测试', '单元测试', '端到端',
    ],
  },
  {
    key: 'domain-hosting',
    label: 'Domains & Hosting',
    keywords: [
      'domain', 'domains', 'dns', 'hosting', 'web hosting', 'ssl certificate', 'registrar', 'nameserver',
      'nameservers', 'tld', 'vps', 'shared hosting', 'domain name', '域名', '解析', '主机', '托管', '备案',
    ],
  },
  {
    key: 'design-icons',
    label: 'Design & Icons',
    keywords: [
      'design', 'designs', 'designer', 'icon', 'icons', 'svg', 'figma', 'ux', 'ui kit', 'ui design',
      'illustration', 'illustrations', 'font', 'fonts', 'typography', 'color palette', 'logo', 'wireframe',
      'prototype', '设计', '图标', '字体', '配色', '原型',
    ],
  },
  {
    key: 'career',
    label: 'Career',
    keywords: [
      'resume', 'cv', 'interview', 'interviews', 'job', 'jobs', 'hiring', 'salary', 'career', 'portfolio',
      'freelance', 'promotion', 'recruiter', '简历', '面试', '求职', '职业', '薪资', '招聘',
    ],
  },
  {
    key: 'learning',
    label: 'Learning',
    keywords: [
      'learn', 'learning', 'tutorial', 'tutorials', 'course', 'courses', 'beginner', 'roadmap', 'study',
      'teach', 'explain', 'practice', 'exercise', 'exercises', 'documentation', 'docs', 'guide', '学习',
      '教程', '入门', '课程', '解释', '文档',
    ],
  },
  {
    key: 'languages',
    label: 'Programming Languages',
    keywords: [
      'python', 'java', 'golang', 'rust', 'c++', 'cpp', 'c#', 'php', 'ruby', 'elixir', 'scala', 'haskell',
      'lua', 'perl', '编程语言',
    ],
  },
  {
    key: 'git-vcs',
    label: 'Git & VCS',
    keywords: [
      'git', 'github', 'gitlab', 'bitbucket', 'branch', 'branches', 'merge', 'rebase', 'commit', 'commits',
      'pull request', 'pull requests', 'version control', '分支', '合并', '提交', '代码仓库',
    ],
  },
  {
    key: 'performance',
    label: 'Performance',
    keywords: [
      'performance', 'optimize', 'optimization', 'optimizing', 'latency', 'caching', 'cache', 'benchmark',
      'benchmarking', 'profiling', 'load time', 'throughput', 'memory leak', 'slow', '性能', '优化', '缓存',
      '延迟', '压测',
    ],
  },
  {
    key: 'observability',
    label: 'Observability',
    keywords: [
      'observability', 'logging', 'log aggregation', 'metrics', 'tracing', 'opentelemetry', 'sentry', 'datadog',
      'alerting', 'alerts', 'monitoring', '日志', '监控', '告警', '链路追踪',
    ],
  },
  {
    key: 'messaging',
    label: 'Messaging',
    keywords: [
      'kafka', 'rabbitmq', 'queue', 'queues', 'pub/sub', 'pubsub', 'websocket', 'websockets', 'socket.io',
      'event bus', 'celery', 'sqs', 'message queue', 'message broker', 'mqtt', '消息队列', '消息中间件',
    ],
  },
  {
    key: 'data-engineering',
    label: 'Data Engineering',
    keywords: [
      'etl', 'data pipeline', 'data pipelines', 'spark', 'airflow', 'data warehouse', 'warehouse', 'analytics',
      'bigquery', 'snowflake', 'pandas', 'dataframe', 'dataframes', 'dbt', 'hadoop', '数据仓库', '数据管道',
      '数据分析',
    ],
  },
  {
    key: 'cli-tools',
    label: 'CLI Tools',
    keywords: [
      'cli', 'terminal', 'command line', 'command-line', 'shell', 'bash', 'zsh', 'powershell', 'argv',
      'commander', 'yargs', 'tui', 'script', 'scripts', '命令行', '终端', '脚本',
    ],
  },
  {
    key: 'open-source',
    label: 'Open Source',
    keywords: [
      'open source', 'open-source', 'oss', 'license', 'licenses', 'mit license', 'apache license', 'contributor',
      'contributors', 'maintainer', 'fork', 'forks', '开源', '许可证', '贡献者',
    ],
  },
  {
    key: 'startup-product',
    label: 'Startup & Product',
    keywords: [
      'startup', 'startups', 'mvp', 'saas', 'pricing', 'growth', 'marketing', 'launch', 'monetization',
      'product-market fit', '创业', '定价', '增长', '营销', '商业化',
    ],
  },
  {
    key: 'ecommerce',
    label: 'E-commerce & Payments',
    keywords: [
      'shopify', 'stripe', 'checkout', 'payment', 'payments', 'ecommerce', 'e-commerce', 'cart',
      'subscription', 'subscriptions', 'billing', 'invoice', 'invoices', '支付', '电商', '订阅', '账单', '结账',
    ],
  },
  {
    key: 'game-dev',
    label: 'Game Dev',
    keywords: [
      'game', 'games', 'game dev', 'unity', 'unreal', 'godot', 'shader', 'shaders', 'webgl', 'three.js',
      'sprite', 'sprites', 'physics engine', '游戏', '着色器',
    ],
  },
  {
    key: 'networking',
    label: 'Networking',
    keywords: [
      'tcp', 'udp', 'http/2', 'http/3', 'http2', 'http3', 'cdn', 'proxy', 'reverse proxy', 'load balancer',
      'load balancing', 'ip address', 'network', 'networking', '网络', '代理', '负载均衡', '带宽',
    ],
  },
];

export const SENSITIVE_CATEGORIES: SensitiveCategory[] = [
  {
    key: 'health',
    keywords: [
      'medical', 'medicine', 'diagnosis', 'symptom', 'symptoms', 'disease', 'illness', 'cancer', 'depression',
      'anxiety', 'therapy', 'therapist', 'medication', 'prescription', 'hospital', 'doctor', 'health condition',
      'mental health', 'pregnancy', '医疗', '疾病', '诊断', '症状', '抑郁', '焦虑', '药物', '药品', '吃药',
      '医院', '医生', '治疗', '健康状况', '怀孕',
    ],
  },
  {
    key: 'religion',
    keywords: [
      'religion', 'religious', 'prayer', 'pray', 'church', 'mosque', 'synagogue', 'temple', 'bible', 'quran',
      'torah', 'buddha', 'buddhism', 'christianity', 'islam', 'hinduism', 'jewish', '宗教', '祈祷', '祷告',
      '教堂', '基督', '伊斯兰', '圣经', '佛教', '古兰经', '寺庙', '信仰',
    ],
  },
  {
    key: 'politics',
    keywords: [
      'politics', 'political', 'election', 'elections', 'vote', 'voting', 'voter', 'president', 'government',
      'parliament', 'senate', 'congress', 'democrat', 'republican', 'protest', '政治', '选举', '投票', '政府',
      '总统', '议会', '政党', '党派', '抗议',
    ],
  },
  {
    key: 'sexual-orientation',
    keywords: [
      'sexual orientation', 'sex life', 'gay', 'lesbian', 'bisexual', 'homosexual', 'transgender', 'lgbt',
      'lgbtq', 'queer', '同性恋', '性取向', '跨性别', '双性恋', '性生活',
    ],
  },
  {
    key: 'race-ethnicity',
    keywords: [
      'racial', 'ethnicity', 'ethnic origin', 'skin color', '种族', '民族', '肤色',
    ],
  },
  {
    key: 'union-membership',
    keywords: ['union membership', 'trade union', 'labor union', '工会', '工会成员'],
  },
  {
    key: 'genetic-biometric',
    keywords: [
      'genetic test', 'genome', 'biometric', 'face recognition', 'fingerprint recognition', '基因', '基因检测',
      '人脸识别', '生物识别',
    ],
  },
  {
    key: 'financial-hardship',
    keywords: [
      'debt', 'debts', 'bankruptcy', 'bankrupt', 'loan', 'loans', 'foreclosure', 'poverty', 'unemployed',
      'unemployment', 'cannot pay rent', "can't pay rent", 'eviction', 'overdraft', '债务', '破产', '贷款',
      '贫困', '失业', '还不起', '欠款', '负债', '欠债', '逾期', '被催收',
    ],
  },
  {
    key: 'minors',
    keywords: [
      'children', 'kids', 'kid', 'teenager', 'teenagers', 'teen', 'teens', 'underage', 'minor child',
      'my son', 'my daughter', '未成年', '儿童', '小孩', '孩子', '青少年', '我的孩子', '小学生', '初中生',
    ],
  },
  {
    key: 'gambling',
    keywords: [
      'gambling', 'gamble', 'casino', 'casinos', 'betting', 'bet', 'wager', 'poker', 'lottery', 'slot machine',
      'sportsbook', '赌博', '博彩', '彩票', '下注', '赌场',
    ],
  },
  {
    key: 'alcohol-tobacco-drugs',
    keywords: [
      'alcohol', 'alcoholic', 'beer', 'beers', 'wine', 'wines', 'whiskey', 'vodka', 'liquor', 'cocktail',
      'cocktails', 'brewery', 'tobacco', 'cigarette', 'cigarettes', 'smoking', 'smoker', 'vape', 'vaping',
      'nicotine', 'cigar', 'cigars', 'cannabis', 'marijuana', 'cocaine', 'drugs', '酒精', '啤酒', '红酒', '白酒',
      '葡萄酒', '喝酒', '酒吧', '香烟', '吸烟', '烟草', '电子烟', '卷烟', '大麻', '毒品',
    ],
  },
  {
    key: 'crime-legal',
    keywords: [
      'arrest', 'criminal record', 'prison', 'lawsuit', 'police report', 'immigration status', 'asylum', '被捕',
      '犯罪记录', '监狱', '诉讼', '移民身份', '庇护',
    ],
  },
  {
    key: 'other-sensitive',
    keywords: [
      'abortion', 'suicide', 'self-harm', 'disability', 'hiv status', 'porn', 'pornography', 'xxx',
      'explicit content', 'weapon', 'weapons', 'firearm', 'firearms', 'gun', 'guns', 'rifle', 'pistol',
      'ammunition', '堕胎', '自杀', '自残', '残疾', '色情', '成人内容', '黄片', '武器', '枪支', '枪械', '弹药',
    ],
  },
];

const CJK_PATTERN = /[\u3400-\u9fff]/;
const regexCache = new Map<string, RegExp>();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keywordRegex(keyword: string): RegExp {
  const cached = regexCache.get(keyword);
  if (cached) return cached;
  const body = escapeRegex(keyword).replace(/\s+/g, '\\s+');
  const regex = new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, 'gi');
  regexCache.set(keyword, regex);
  return regex;
}

function countKeyword(text: string, keyword: string): number {
  if (CJK_PATTERN.test(keyword)) {
    let count = 0;
    let cursor = 0;
    while (cursor < text.length) {
      const index = text.indexOf(keyword, cursor);
      if (index === -1) break;
      count += 1;
      cursor = index + keyword.length;
    }
    return count;
  }
  const regex = keywordRegex(keyword);
  regex.lastIndex = 0;
  let count = 0;
  while (regex.exec(text) !== null) {
    count += 1;
    if (count > 50) break;
  }
  return count;
}

/** "Health check" is a common developer phrase, not health data. Strip it before sensitive matching. */
function stripBenignHealthPhrases(text: string): string {
  return text
    .replace(/\bhealth\s*(?:check|checks|endpoint|endpoints|probe|probes|route)\b/gi, ' ')
    .replace(/健康检查/g, ' ');
}

export function detectSensitiveCategory(text: string): string | null {
  const normalized = stripBenignHealthPhrases(text);
  for (const category of SENSITIVE_CATEGORIES) {
    for (const keyword of category.keywords) {
      if (countKeyword(normalized, keyword) > 0) return category.key;
    }
  }
  return null;
}

export interface TopicExtractionResult {
  topics: string[];
  sensitive: boolean;
  category: string | null;
}

/**
 * Deterministic developer-topic extraction from plain text.
 * If any sensitive category is detected, ALL topics are discarded.
 */
export function extractTopics(texts: string[]): TopicExtractionResult {
  const joined = texts.join('\n').slice(0, 8000);
  const category = detectSensitiveCategory(joined);
  if (category) {
    return { topics: [], sensitive: true, category };
  }
  const scored: Array<{ key: string; score: number; order: number }> = [];
  TOPICS.forEach((topic, order) => {
    let score = 0;
    for (const keyword of topic.keywords) {
      score += countKeyword(joined, keyword);
    }
    if (score > 0) scored.push({ key: topic.key, score, order });
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return {
    topics: scored.slice(0, MAX_EXTRACTED_TOPICS).map((item) => item.key),
    sensitive: false,
    category: null,
  };
}

export function topicLabel(key: string): string {
  return TOPICS.find((topic) => topic.key === key)?.label ?? key;
}

export function topicLabels(keys: string[]): string[] {
  return keys.map(topicLabel);
}

export function isValidTopicKey(key: unknown): key is string {
  return typeof key === 'string' && TOPICS.some((topic) => topic.key === key);
}

export function getTopicCatalog(): Array<{ key: string; label: string }> {
  return TOPICS.map(({ key, label }) => ({ key, label }));
}

export type TopicListResult =
  | { ok: true; topics: string[] }
  | { ok: false; message: string };

export function normalizeCampaignTopics(value: unknown): TopicListResult {
  if (value === undefined || value === null) return { ok: true, topics: [] };
  if (!Array.isArray(value)) {
    return { ok: false, message: 'Topic targeting must be an array of topic keys' };
  }
  const invalid: string[] = [];
  const seen = new Set<string>();
  const topics: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !isValidTopicKey(item)) {
      invalid.push(String(item));
      continue;
    }
    if (!seen.has(item)) {
      seen.add(item);
      topics.push(item);
    }
  }
  if (invalid.length > 0) {
    return { ok: false, message: `Unknown topic(s): ${invalid.slice(0, 5).join(', ')}` };
  }
  if (topics.length > MAX_CAMPAIGN_TOPICS) {
    return { ok: false, message: `Select at most ${MAX_CAMPAIGN_TOPICS} topics` };
  }
  return { ok: true, topics };
}
