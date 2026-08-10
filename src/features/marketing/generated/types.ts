import type { PlatformArticle } from '../content';

export interface IntegrationCodeExample {
  title: string;
  language: 'bash' | 'json' | 'jsonc' | 'typescript' | 'javascript' | 'python' | 'yaml';
  code: string;
}

export interface IntegrationStep {
  title: string;
  body: string;
  code?: IntegrationCodeExample;
}

export interface IntegrationSection {
  eyebrow?: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  code?: IntegrationCodeExample;
}

export interface IntegrationFaq {
  question: string;
  answer: string;
}

export interface IntegrationReference {
  label: string;
  url: string;
}

export interface IntegrationArticle extends PlatformArticle {
  articleKind: 'integration';
  integrationType: 'search' | 'fetch';
  readTime: string;
  prerequisites: string[];
  steps: IntegrationStep[];
  sections: IntegrationSection[];
  faq: IntegrationFaq[];
  references: IntegrationReference[];
}

export function isIntegrationArticle(article: PlatformArticle): article is IntegrationArticle {
  return 'articleKind' in article && article.articleKind === 'integration';
}
