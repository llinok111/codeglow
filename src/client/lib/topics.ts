import type { Lang } from './i18n.js';

export interface TopicOption {
  key: string;
  labelEn: string;
  labelZh: string;
}

/** Keep in sync with src/server/services/topics.ts (26 allowlisted developer topics). */
export const TOPIC_OPTIONS: TopicOption[] = [
  { key: 'databases', labelEn: 'Databases', labelZh: '数据库' },
  { key: 'frontend', labelEn: 'Frontend', labelZh: '前端' },
  { key: 'backend', labelEn: 'Backend', labelZh: '后端' },
  { key: 'cloud', labelEn: 'Cloud', labelZh: '云服务' },
  { key: 'devops', labelEn: 'DevOps', labelZh: 'DevOps' },
  { key: 'api', labelEn: 'API', labelZh: 'API' },
  { key: 'security', labelEn: 'Security', labelZh: '安全' },
  { key: 'mobile', labelEn: 'Mobile', labelZh: '移动端' },
  { key: 'ai-ml', labelEn: 'AI & ML', labelZh: 'AI / 机器学习' },
  { key: 'testing', labelEn: 'Testing', labelZh: '测试' },
  { key: 'domain-hosting', labelEn: 'Domains & Hosting', labelZh: '域名与托管' },
  { key: 'design-icons', labelEn: 'Design & Icons', labelZh: '设计与图标' },
  { key: 'career', labelEn: 'Career', labelZh: '职业发展' },
  { key: 'learning', labelEn: 'Learning', labelZh: '学习' },
  { key: 'languages', labelEn: 'Programming Languages', labelZh: '编程语言' },
  { key: 'git-vcs', labelEn: 'Git & VCS', labelZh: 'Git 与版本控制' },
  { key: 'performance', labelEn: 'Performance', labelZh: '性能' },
  { key: 'observability', labelEn: 'Observability', labelZh: '可观测性' },
  { key: 'messaging', labelEn: 'Messaging', labelZh: '消息队列' },
  { key: 'data-engineering', labelEn: 'Data Engineering', labelZh: '数据工程' },
  { key: 'cli-tools', labelEn: 'CLI Tools', labelZh: '命令行工具' },
  { key: 'open-source', labelEn: 'Open Source', labelZh: '开源' },
  { key: 'startup-product', labelEn: 'Startup & Product', labelZh: '创业与产品' },
  { key: 'ecommerce', labelEn: 'E-commerce & Payments', labelZh: '电商与支付' },
  { key: 'game-dev', labelEn: 'Game Dev', labelZh: '游戏开发' },
  { key: 'networking', labelEn: 'Networking', labelZh: '网络' },
];

const TOPIC_MAP = new Map(TOPIC_OPTIONS.map((topic) => [topic.key, topic]));

export function topicLabel(key: string, lang: Lang): string {
  const topic = TOPIC_MAP.get(key);
  if (!topic) return key;
  return lang === 'zh' ? topic.labelZh : topic.labelEn;
}

export function topicLabels(keys: string[], lang: Lang): string[] {
  return keys.map((key) => topicLabel(key, lang));
}
